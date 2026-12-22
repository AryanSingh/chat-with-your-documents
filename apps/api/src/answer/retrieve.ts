import type { Sql } from '../db/index.js';
import type { Embed, LineSpan } from '../ingest/types.js';
import { chooseContext } from './context.js';
import type { Source } from './verify.js';

/** Small libraries are sent whole: retrieval can miss, reading everything cannot. */
export const CONTEXT_CHARS = 60_000;
const CANDIDATES = 40;
const TOP = 14;
/** How far around a hit to look for the rest of its table. */
const REACH = 25;

export type Passage = Source & { documentId: string; versionId: string; version: number; ordinal: number; page: number | null; aiDirected: boolean };
export type Scope = { ready: string[]; excluded: { documentId: string; versionId: string; name: string }[] };

/** Splits the chosen documents into those we can search now and those we have to leave out. */
export async function findScope(sql: Sql, documentIds: string[]): Promise<Scope & { found: number }> {
  const { rows } = await sql.query<{ id: string; name: string; version_id: string; status: string }>(
    `SELECT d.id, d.name, v.id AS version_id, v.status FROM documents d JOIN versions v ON v.id = d.current_version_id
      WHERE cardinality($1::uuid[]) = 0 OR d.id = ANY($1)`,
    [documentIds],
  );
  return {
    found: rows.length,
    ready: rows.filter((r) => r.status === 'ready').map((r) => r.version_id),
    excluded: rows.filter((r) => r.status !== 'ready').map((r) => ({ documentId: r.id, versionId: r.version_id, name: r.name })),
  };
}

export async function totalChars(sql: Sql, versions: string[]): Promise<number> {
  const { rows } = await sql.query<{ total: number }>(
    'SELECT coalesce(sum(length(content)), 0)::int AS total FROM chunks WHERE version_id = ANY($1)', [versions]);
  return rows[0]!.total;
}

export async function readAll(sql: Sql, versions: string[]): Promise<Passage[]> {
  return load(sql, `c.version_id = ANY($1)`, [versions]);
}

/** Evenly spaced passages from start to end, for an overview of a document too long to send. */
export async function sample(sql: Sql, versions: string[], total: number): Promise<Passage[]> {
  const step = Math.ceil(total / CONTEXT_CHARS);
  return fit(await load(sql, `c.version_id = ANY($1) AND (c.ordinal < 4 OR c.ordinal % $2 = 0)`, [versions, step]));
}

/**
 * Vector search finds paraphrases; full text finds exact names, codes and figures.
 * Reciprocal rank fusion merges the two without having to compare their scores.
 */
export async function search(sql: Sql, embed: Embed, versions: string[], question: string): Promise<{ passages: Passage[]; closest: Passage[] }> {
  const [vector] = await embed([question], 'query');
  const { rows } = await sql.query<{ id: string }>(
    `WITH q AS (
       -- OR the words together: a question shares only some of its words with the answer.
       SELECT replace((plainto_tsquery('english', $3) || plainto_tsquery('simple', $3))::text, '&', '|')::tsquery AS terms
     ), by_vector AS (
       SELECT id, row_number() OVER (ORDER BY embedding <=> $2::vector) AS rank FROM chunks
        WHERE version_id = ANY($1) ORDER BY rank LIMIT ${CANDIDATES}
     ), by_text AS (
       SELECT id, row_number() OVER (ORDER BY ts_rank_cd(search, terms, 1) DESC) AS rank FROM chunks, q
        WHERE version_id = ANY($1) AND search @@ terms ORDER BY rank LIMIT ${CANDIDATES}
     )
     SELECT id FROM (SELECT * FROM by_vector UNION ALL SELECT * FROM by_text) both_lists
      GROUP BY id ORDER BY sum(1.0 / (60 + rank)) DESC, id LIMIT ${TOP}`,
    [versions, `[${vector!.join(',')}]`, question],
  );
  const ids = rows.map((r) => r.id);
  const around = await load(
    sql,
    `EXISTS (SELECT 1 FROM chunks hit WHERE hit.id = ANY($1) AND hit.version_id = c.version_id AND abs(hit.ordinal - c.ordinal) <= ${REACH})`,
    [ids],
  );
  const byId = new Map(around.map((p) => [p.id, p]));
  return { passages: chooseContext(ids, around, CONTEXT_CHARS), closest: ids.slice(0, 3).flatMap((id) => byId.get(id) ?? []) };
}

function fit<T extends Passage>(passages: T[]): T[] {
  let used = 0;
  return passages.filter((p) => {
    if (used + p.content.length > CONTEXT_CHARS) return false;
    used += p.content.length;
    return true;
  });
}

type Loaded = Passage & { id: string; kind: string };

async function load(sql: Sql, where: string, params: unknown[]): Promise<Loaded[]> {
  const { rows } = await sql.query<{
    id: string; document_id: string; version_id: string; number: number; name: string; ordinal: number; kind: string; heading: string | null;
    content: string; before: string | null; after: string | null; lines: LineSpan[]; page_start: number; page_count: number | null; ai_directed: boolean;
  }>(
    `SELECT c.id, d.id AS document_id, c.version_id, v.number, d.name, c.ordinal, c.kind, c.heading, c.content, c.lines, c.page_start, v.page_count, c.ai_directed,
            (SELECT content FROM chunks p WHERE p.version_id = c.version_id AND p.ordinal = c.ordinal - 1) AS before,
            (SELECT content FROM chunks n WHERE n.version_id = c.version_id AND n.ordinal = c.ordinal + 1) AS after
       FROM chunks c JOIN versions v ON v.id = c.version_id JOIN documents d ON d.current_version_id = v.id
      WHERE v.status = 'ready' AND ${where}
      ORDER BY d.name, d.id, c.ordinal`,
    params,
  );
  return rows.map((r, i) => ({
    id: r.id, alias: `S${i + 1}`, documentId: r.document_id, versionId: r.version_id, version: r.number, documentName: r.name, ordinal: r.ordinal, kind: r.kind,
    heading: r.heading, content: r.content, before: r.before, after: r.after, lines: r.lines, page: r.page_count === null ? null : r.page_start, aiDirected: r.ai_directed,
  }));
}
