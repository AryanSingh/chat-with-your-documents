import type { AskRequest } from '@app/shared';
import type { z } from 'zod';
import type { Db, Sql } from '../db/index.js';
import { AppError, notFound } from '../http/errors.js';
import type { Embed } from '../ingest/types.js';
import { appendTurn, recentTurns, type StoredAnswer, type StoredCitation } from './history.js';
import { ModelUnavailable, type ChatModel } from './llm.js';
import { checkRequest, draftRequest, redraftRequest, rewriteRequest } from './prompts.js';
import { CONTEXT_CHARS, findScope, readAll, sample, search, totalChars, type Passage, type Scope } from './retrieve.js';
import { verifyClaim, type DraftClaim, type VerifiedClaim } from './verify.js';

type Input = z.output<typeof AskRequest>;
type Deps = { db: Db; embed: Embed; model: ChatModel | null };

/** Returns the conversation the exchange was saved to. Nothing is stored or returned unless every check passed. */
export async function ask(deps: Deps, user: string, input: Input): Promise<string> {
  // The model takes seconds, so no transaction stays open while it works. If a source is
  // replaced or deleted meanwhile, saving fails and we start again from the current documents.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { answer, excluded } = await compose(deps, user, input);
    const saved = await deps.db.withUser(user, (sql) => appendTurn(sql, user, input, answer, excluded));
    if (saved) return saved;
  }
  throw new AppError('answer_unavailable', 'Your documents changed while we were answering. Please ask again.');
}

async function compose({ db, embed, model }: Deps, user: string, input: Input): Promise<{ answer: StoredAnswer; excluded: Scope['excluded'] }> {
  const documentIds = [...new Set(input.documentIds ?? [])];
  const { turns, scope } = await db.withUser(user, async (sql) => {
    const found = await findScope(sql, documentIds);
    if (documentIds.length > 0 && found.found !== documentIds.length) throw notFound();
    return { scope: found, turns: input.conversationId ? await recentTurns(sql, input.conversationId) : [] };
  });
  const { excluded } = scope;
  const empty: StoredAnswer = { status: 'not_found', claims: [], related: [], withheldCount: 0 };
  if (scope.ready.length === 0) return { answer: empty, excluded };

  try {
    const question = model && turns.length > 0 && input.mode === 'question'
      ? (await model.complete(rewriteRequest(input.question, turns))).question.trim() || input.question
      : input.question;

    const { passages, closest } = await db.withUser(user, (sql) => gather(sql, embed, scope.ready, question, input.mode, model !== null));
    const related = closest.map(asPassageCitation);
    if (!model) return { answer: { ...empty, status: 'quotes_only', related }, excluded };

    const labelled = passages.map((p, i) => ({ ...p, alias: `S${i + 1}` }));
    const sources = new Map(labelled.map((p) => [p.alias, p]));
    const request = draftRequest(question, labelled, input.mode === 'overview');
    const verify = (claims: DraftClaim[]) => claims.flatMap((c) => verifyClaim(c, sources, input.question) ?? []);
    let draft = await model.complete(request);
    let verified = verify(draft.claims);
    if (verified.length < draft.claims.length) {
      const second = await model.complete(redraftRequest(request));
      const better = verify(second.claims);
      if (better.length > verified.length) [draft, verified] = [second, better];
    }
    const { kept, unsupported } = await supportedOnly(model, question, verified, sources);
    const withheldCount = draft.claims.length - verified.length + unsupported;
    if (kept.length === 0) return { answer: { ...empty, related, withheldCount }, excluded };

    const claims = kept.map((c) => ({
      text: c.text,
      citations: c.evidence.map((e) => {
        const p = sources.get(e.alias)!;
        return { ...describe(p), page: p.page === null ? null : (e.highlights[0]?.page ?? p.page), quote: e.quote, highlights: e.highlights };
      }),
    }));
    return { answer: { status: 'answered', claims, related: [], withheldCount }, excluded };
  } catch (error) {
    if (error instanceof ModelUnavailable) {
      throw new AppError('answer_unavailable', 'We could not produce a checked answer just now. Please try again.');
    }
    throw error;
  }
}

async function gather(sql: Sql, embed: Embed, versions: string[], question: string, mode: Input['mode'], canReadAll: boolean) {
  const total = await totalChars(sql, versions);
  if (mode === 'overview') {
    const passages = total <= CONTEXT_CHARS ? await readAll(sql, versions) : await sample(sql, versions, total);
    return { passages, closest: passages.slice(0, 3) };
  }
  const found = await search(sql, embed, versions, question);
  return canReadAll && total <= CONTEXT_CHARS ? { passages: await readAll(sql, versions), closest: found.closest } : found;
}

async function supportedOnly(model: ChatModel, question: string, claims: VerifiedClaim[], sources: Map<string, Passage>) {
  if (claims.length === 0) return { kept: [], unsupported: 0 };
  const { results } = await model.complete(checkRequest(question, claims, sources));
  const verdicts = new Map(results.map((r) => [r.id, r]));
  // A claim the checker skipped counts as unsupported.
  const supported = claims.map((claim, i) => ({ claim, verdict: verdicts.get(`C${i + 1}`) })).filter((c) => c.verdict?.supported);
  return { kept: supported.filter((c) => c.verdict?.relevant).map((c) => c.claim), unsupported: claims.length - supported.length };
}

const describe = (p: Passage): Omit<StoredCitation, 'quote' | 'highlights' | 'page'> => ({
  documentId: p.documentId, versionId: p.versionId, version: p.version, heading: p.heading, aiDirected: p.aiDirected,
});

function asPassageCitation(p: Passage): StoredCitation {
  const end = p.content.length <= 400 ? p.content.length : Math.max(p.content.lastIndexOf(' ', 400), 200);
  const highlights = p.lines.filter((l) => l.start < end).flatMap((l) => (l.bbox ? [{ page: l.page, bbox: l.bbox }] : []));
  return { ...describe(p), page: p.page, quote: p.content.slice(0, end), highlights };
}

