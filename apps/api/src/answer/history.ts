import type { Answer, AskRequest, Citation, Conversation, ConversationSummary, Message } from '@app/shared';
import type { z } from 'zod';
import type { Sql } from '../db/index.js';
import { notFound } from '../http/errors.js';
import type { Turn } from './prompts.js';
import type { Scope } from './retrieve.js';

/**
 * Stored answers hold ids, not document names, so a rename or deletion can never leave
 * a stale name behind. Names and "outdated" are worked out each time an answer is read.
 */
export type StoredCitation = Omit<Citation, 'documentName' | 'version'> & { versionId: string };
export type StoredAnswer = Pick<Answer, 'status' | 'withheldCount'> & {
  claims: { text: string; citations: StoredCitation[] }[];
  related: StoredCitation[];
};

/** Saves the exchange, or returns null if any source is no longer the current version. */
export async function appendTurn(
  sql: Sql, user: string, input: z.output<typeof AskRequest>, answer: StoredAnswer, excluded: Scope['excluded'],
): Promise<string | null> {
  const used = new Map([...answer.claims.flatMap((c) => c.citations), ...answer.related].map((c) => [c.versionId, c.documentId]));
  // The lock makes a delete or replace wait until this answer is linked to its sources, so it gets erased or marked too.
  const current = await sql.query('SELECT 1 FROM documents WHERE current_version_id = ANY($1) ORDER BY id FOR SHARE', [[...used.keys()]]);
  if (current.rowCount !== used.size) return null;

  let conversation = input.conversationId;
  if (conversation) {
    const touched = await sql.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conversation]);
    if (!touched.rowCount) throw notFound();
  } else {
    const title = input.question.replace(/\s+/g, ' ').slice(0, 80);
    const created = await sql.query<{ id: string }>('INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING id', [user, title]);
    conversation = created.rows[0]!.id;
  }
  await sql.query(`INSERT INTO messages (user_id, conversation_id, role, text) VALUES ($1, $2, 'user', $3)`, [user, conversation, input.question]);
  const reply = await sql.query<{ id: string }>(
    `INSERT INTO messages (user_id, conversation_id, role, answer) VALUES ($1, $2, 'assistant', $3) RETURNING id`,
    [user, conversation, JSON.stringify(answer)],
  );
  const link = `INSERT INTO message_sources (user_id, message_id, document_id, version_id, role)
                SELECT $1, $2, d.id, s.version_id, $5 FROM unnest($3::uuid[], $4::uuid[]) AS s(document_id, version_id)
                  JOIN documents d ON d.id = s.document_id`;
  await sql.query(link, [user, reply.rows[0]!.id, [...used.values()], [...used.keys()], 'used']);
  await sql.query(link, [user, reply.rows[0]!.id, excluded.map((e) => e.documentId), excluded.map((e) => e.versionId), 'excluded']);
  return conversation;
}

export async function listConversations(sql: Sql): Promise<ConversationSummary[]> {
  const { rows } = await sql.query<{ id: string; title: string; updated_at: Date }>('SELECT * FROM conversations ORDER BY updated_at DESC LIMIT 200');
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at.toISOString() }));
}

export async function readConversation(sql: Sql, id: string): Promise<Conversation> {
  const found = await sql.query<{ id: string; title: string; updated_at: Date }>('SELECT * FROM conversations WHERE id = $1', [id]);
  const row = found.rows[0];
  if (!row) throw notFound();
  return { id: row.id, title: row.title, updatedAt: row.updated_at.toISOString(), messages: await readMessages(sql, id) };
}

export async function deleteConversation(sql: Sql, id: string): Promise<void> {
  const { rowCount } = await sql.query('DELETE FROM conversations WHERE id = $1', [id]);
  if (!rowCount) throw notFound();
}

/** Earlier turns for resolving "it" and "that". Answers from replaced or deleted documents are left out. */
export async function recentTurns(sql: Sql, conversation: string): Promise<Turn[]> {
  const messages = await readMessages(sql, conversation);
  if (messages.length === 0) throw notFound();
  const turns: Turn[] = [];
  for (const m of messages) {
    if (m.role === 'user') turns.push({ question: m.text, answer: [] });
    else if (m.answer.status === 'answered' && !m.answer.outdated) turns.at(-1)?.answer.push(...m.answer.claims.map((c) => c.text));
  }
  return turns.slice(-4);
}

type MessageRow = { id: string; role: 'user' | 'assistant'; text: string | null; answer: StoredAnswer | null; created_at: Date };
type SourceRow = { message_id: string; document_id: string; version_id: string; role: 'used' | 'excluded'; name: string; current: boolean; number: number | null };

async function readMessages(sql: Sql, conversation: string): Promise<Message[]> {
  const { rows } = await sql.query<MessageRow>('SELECT id, role, text, answer, created_at FROM messages WHERE conversation_id = $1 ORDER BY seq', [conversation]);
  const sources = await sql.query<SourceRow>(
    `SELECT s.message_id, s.document_id, s.version_id, s.role, d.name, d.current_version_id = s.version_id AS current, v.number
       FROM message_sources s JOIN messages m ON m.id = s.message_id JOIN documents d ON d.id = s.document_id
       LEFT JOIN versions v ON v.id = s.version_id
      WHERE m.conversation_id = $1`,
    [conversation],
  );
  return rows.map((row): Message => {
    const base = { id: row.id, createdAt: row.created_at.toISOString() };
    if (row.role === 'user') return { ...base, role: 'user', text: row.text ?? '' };
    return { ...base, role: 'assistant', answer: present(row.answer!, sources.rows.filter((s) => s.message_id === row.id)) };
  });
}

function present(stored: StoredAnswer, sources: SourceRow[]): Answer {
  const used = new Map(sources.filter((s) => s.role === 'used').map((s) => [s.version_id, s]));
  const cite = ({ versionId, ...citation }: StoredCitation): Citation[] => {
    const source = used.get(versionId);
    // version 0 means "an earlier one": its record was purged when the replacement became ready.
    return source ? [{ ...citation, documentName: source.name, version: source.number ?? 0 }] : [];
  };
  return {
    status: stored.status,
    claims: stored.claims.map((c) => ({ text: c.text, citations: c.citations.flatMap(cite) })),
    related: stored.related.flatMap(cite),
    withheldCount: stored.withheldCount,
    excludedDocuments: sources.filter((s) => s.role === 'excluded').map((s) => s.name),
    outdated: [...used.values()].some((s) => !s.current),
  };
}
