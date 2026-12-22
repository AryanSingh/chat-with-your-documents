/**
 * Asks a running app questions with known answers, the way a user would, and scores what comes back.
 *   npm run eval -- <folder with questions.json and docs/> [--url http://localhost:3000] [--only id,id]
 * A wrong answer and a missing answer are counted separately, because they are not equally bad.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Answer, AskResponse, DocumentSummary } from '@app/shared';
import { z } from 'zod';

const Questions = z.array(z.object({
  id: z.coerce.string(),
  docs: z.array(z.string()).min(1),
  question: z.string(),
  type: z.string(),
  answerable: z.boolean(),
  expected: z.array(z.string()).default([]),
  anyOf: z.array(z.array(z.string())).default([]),
  forbidden: z.array(z.string()).default([]),
  page: z.number().nullish(),
}));
type Question = z.infer<typeof Questions>[number];
type Outcome = 'correct' | 'wrong' | 'missed' | 'refused' | 'error';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { url: { type: 'string', default: 'http://localhost:3000' }, only: { type: 'string' }, out: { type: 'string' } },
});
const folder = path.resolve(process.env.INIT_CWD ?? '.', positionals[0] ?? 'apps/api/eval/sample');
let cookie = '';

async function call<T>(method: string, route: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(`${values.url}/api${route}`, {
    method,
    headers: { cookie, ...(body !== undefined && !form && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: form ? body : JSON.stringify(body) }),
    signal: AbortSignal.timeout(1_800_000),
  });
  cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? cookie;
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

const flat = (s: string) => s.normalize('NFKC').toLowerCase().replace(/(?<=\d)[,\s](?=\d{2,3}\b)/g, '').replace(/[–—‑]/g, '-').replace(/\s+/g, ' ');
const has = (answer: string, wanted: string) => {
  const escaped = flat(wanted).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\d.]|\\p{L})${escaped}(?![\\d]|\\.\\d|\\p{L})`, 'u').test(flat(answer));
};

function judge(q: Question, answer: Answer): { outcome: Outcome; pageOk: boolean | null } {
  const text = answer.claims.map((c) => c.text).join('\n');
  if (!q.answerable) return { outcome: answer.status === 'answered' ? 'wrong' : 'refused', pageOk: null };
  if (answer.status !== 'answered') return { outcome: 'missed', pageOk: null };
  const right = q.expected.every((e) => has(text, e)) && q.anyOf.every((options) => options.some((o) => has(text, o))) && !q.forbidden.some((f) => has(text, f));
  const pages = answer.claims.flatMap((c) => c.citations.map((x) => x.page));
  return { outcome: right ? 'correct' : 'wrong', pageOk: q.page ? pages.includes(q.page) : null };
}

const all = Questions.parse(JSON.parse(await readFile(path.join(folder, 'questions.json'), 'utf8')));
const wanted = values.only?.split(',');
const questions = wanted ? all.filter((q) => wanted.includes(q.id)) : all;

await call('POST', '/auth/signup', { email: `eval-${Date.now()}@example.com`, password: 'evaluation-only-account' });
const ids = new Map<string, string>();
for (const name of new Set(questions.flatMap((q) => q.docs))) {
  const form = new FormData();
  form.set('onConflict', 'keep_both');
  form.set('file', new Blob([new Uint8Array(await readFile(path.join(folder, 'docs', name)))]), name);
  const started = Date.now();
  const { id } = await call<DocumentSummary>('POST', '/documents', form);
  let document: DocumentSummary | undefined;
  do {
    await new Promise((resolve) => setTimeout(resolve, 500));
    document = (await call<DocumentSummary[]>('GET', '/documents')).find((d) => d.id === id);
  } while (document?.status === 'processing');
  console.log(`${name}: ${document?.status}, ${document?.pageCount ?? '-'} pages, ${((Date.now() - started) / 1000).toFixed(1)}s ${document?.failure ?? ''}`);
  ids.set(name, id);
}

const results: { id: string; type: string; outcome: Outcome; pageOk: boolean | null; seconds: number; withheld: number; answer: string }[] = [];
for (const q of questions) {
  const started = Date.now();
  let result: { outcome: Outcome; pageOk: boolean | null } = { outcome: 'error', pageOk: null };
  let answer = '';
  let withheld = 0;
  try {
    const { reply } = await call<AskResponse>('POST', '/ask', { question: q.question, documentIds: q.docs.map((d) => ids.get(d)) });
    if (reply.role === 'assistant') {
      result = judge(q, reply.answer);
      withheld = reply.answer.withheldCount;
      answer = reply.answer.claims.map((c) => `${c.text} [p.${c.citations.map((x) => x.page).join(',')}]`).join(' / ') || reply.answer.status;
    }
  } catch (error) {
    answer = error instanceof Error ? error.message : 'failed';
  }
  results.push({ id: q.id, type: q.type, ...result, seconds: (Date.now() - started) / 1000, withheld, answer });
  console.log(`${result.outcome.padEnd(8)} ${q.id} [${q.type}] ${q.question}\n         ${answer}`);
}

const count = (o: Outcome) => results.filter((r) => r.outcome === o).length;
const answerable = questions.filter((q) => q.answerable).length;
const paged = results.filter((r) => r.pageOk !== null);
const seconds = results.map((r) => r.seconds).sort((a, b) => a - b);
console.log(`
answerable:   ${count('correct')}/${answerable} correct, ${count('missed')} said "not found"
unanswerable: ${count('refused')}/${questions.length - answerable} refused
wrong answers: ${count('wrong')}   errors: ${count('error')}
right page cited: ${paged.filter((r) => r.pageOk).length}/${paged.length}
median time: ${seconds[Math.floor(seconds.length / 2)]?.toFixed(1)}s`);
if (values.out) await writeFile(path.resolve(process.env.INIT_CWD ?? '.', values.out), JSON.stringify(results, null, 2));
