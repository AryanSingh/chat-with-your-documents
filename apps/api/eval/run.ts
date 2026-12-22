/**
 * Asks a running app questions with known answers, the way a user would, and scores what comes back.
 *   npm run eval -- <folder with questions.json and docs/> [--url http://localhost:3000] [--only id,id]
 * A wrong answer and a missing answer are counted separately, because they are not equally bad.
 */
import { randomUUID } from 'node:crypto';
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
type Account = { cookie: string };

async function call<T>(account: Account, method: string, route: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(`${values.url}/api${route}`, {
    method,
    headers: { cookie: account.cookie, ...(body !== undefined && !form && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: form ? body : JSON.stringify(body) }),
    signal: AbortSignal.timeout(1_800_000),
  });
  account.cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? account.cookie;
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

type Result = { id: string; type: string; outcome: Outcome; pageOk: boolean | null; seconds: number; withheld: number; answer: string };

/** One account per lead document, so documents run side by side without sharing anything. */
async function runGroup(group: Question[]): Promise<Result[]> {
  const account: Account = { cookie: '' };
  await call(account, 'POST', '/auth/signup', { email: `eval-${randomUUID()}@example.com`, password: 'evaluation-only-account' });
  const ids = new Map<string, string>();
  for (const name of new Set(group.flatMap((q) => q.docs))) ids.set(name, await upload(account, name));

  const results: Result[] = [];
  for (const q of group) {
    const started = Date.now();
    let verdict: { outcome: Outcome; pageOk: boolean | null } = { outcome: 'error', pageOk: null };
    let answer = '';
    let withheld = 0;
    try {
      const { reply } = await call<AskResponse>(account, 'POST', '/ask', { question: q.question, documentIds: q.docs.map((d) => ids.get(d)) });
      if (reply.role === 'assistant') {
        verdict = judge(q, reply.answer);
        withheld = reply.answer.withheldCount;
        answer = reply.answer.claims.map((c) => `${c.text} [p.${c.citations.map((x) => x.page).join(',')}]`).join(' / ') || reply.answer.status;
      }
    } catch (error) {
      answer = error instanceof Error ? error.message : 'failed';
    }
    results.push({ id: q.id, type: q.type, ...verdict, seconds: (Date.now() - started) / 1000, withheld, answer });
    console.log(`${verdict.outcome.padEnd(8)} ${q.id} [${q.type}] ${q.question}\n         ${answer}${withheld ? ` (${withheld} withheld)` : ''}`);
  }
  return results;
}

async function upload(account: Account, name: string): Promise<string> {
  const form = new FormData();
  form.set('onConflict', 'keep_both');
  form.set('file', new Blob([new Uint8Array(await readFile(path.join(folder, 'docs', name)))]), name);
  const started = Date.now();
  const { id } = await call<DocumentSummary>(account, 'POST', '/documents', form);
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const document = (await call<DocumentSummary[]>(account, 'GET', '/documents')).find((d) => d.id === id);
    if (document?.status === 'processing') continue;
    console.log(`${name}: ${document?.status}, ${document?.pageCount ?? '-'} pages, ${((Date.now() - started) / 1000).toFixed(1)}s ${document?.failure ?? ''}`);
    return id;
  }
}

const groups = new Map<string, Question[]>();
for (const q of questions) groups.set(q.docs[0]!, [...(groups.get(q.docs[0]!) ?? []), q]);
const results = (await Promise.all([...groups.values()].map(runGroup))).flat();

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
