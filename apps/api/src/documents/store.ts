import { createHash } from 'node:crypto';
import type { DocumentKind, DocumentSummary } from '@app/shared';
import type { Sql } from '../db/index.js';
import { AppError, notFound } from '../http/errors.js';
import { sameDocumentName } from './names.js';

const MAX_DOCUMENTS = 200;
export type Upload = { name: string; kind: DocumentKind; bytes: Buffer };

type Row = {
  id: string; name: string; kind: DocumentKind; number: number; status: DocumentSummary['status'];
  failure: string | null; page_count: number | null; pages_without_text: number[]; created_at: Date;
  has_previous: boolean; has_ai_text: boolean;
};

export async function listDocuments(sql: Sql, only?: string): Promise<DocumentSummary[]> {
  const { rows } = await sql.query<Row>(
    `SELECT d.id, d.name, v.kind, v.number, v.status, v.failure, v.page_count, v.pages_without_text, v.created_at,
            EXISTS (SELECT 1 FROM versions p WHERE p.document_id = d.id AND p.status = 'ready' AND p.id <> v.id) AS has_previous,
            EXISTS (SELECT 1 FROM chunks c WHERE c.version_id = v.id AND c.ai_directed) AS has_ai_text
       FROM documents d JOIN versions v ON v.id = d.current_version_id
      WHERE $1::uuid IS NULL OR d.id = $1
      ORDER BY v.created_at DESC`,
    [only ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    version: r.number,
    status: r.status,
    failure: r.failure,
    canRestorePrevious: r.status === 'failed' && r.has_previous,
    pageCount: r.page_count,
    pagesWithoutText: r.pages_without_text,
    hasAiDirectedText: r.has_ai_text,
    uploadedAt: r.created_at.toISOString(),
  }));
}

async function getDocument(sql: Sql, id: string): Promise<DocumentSummary> {
  const [document] = await listDocuments(sql, id);
  if (!document) throw notFound();
  return document;
}

export async function addDocument(sql: Sql, user: string, upload: Upload, keepBoth: boolean): Promise<DocumentSummary> {
  // Two uploads of one file at the same moment must not both pass the checks below.
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [user]);
  await refuseDuplicate(sql, upload);

  const existing = await sql.query<{ id: string; name: string }>('SELECT id, name FROM documents');
  if (existing.rows.length >= MAX_DOCUMENTS) {
    throw new AppError('invalid_request', `You can keep up to ${MAX_DOCUMENTS} documents. Delete some to add more.`);
  }
  const similar = existing.rows.filter((d) => sameDocumentName(d.name, upload.name));
  if (similar.length > 0 && !keepBoth) {
    throw new AppError('possible_new_version', 'This looks like a new version of a document you already have.', similar);
  }
  const created = await sql.query<{ id: string }>('INSERT INTO documents (user_id, name) VALUES ($1, $2) RETURNING id', [user, upload.name]);
  const id = created.rows[0]!.id;
  await addVersion(sql, user, id, 1, upload);
  return getDocument(sql, id);
}

export async function replaceDocument(sql: Sql, user: string, id: string, upload: Upload): Promise<DocumentSummary> {
  await lockDocument(sql, id);
  await refuseDuplicate(sql, upload);
  const { rows } = await sql.query<{ next: number }>('SELECT max(number) + 1 AS next FROM versions WHERE document_id = $1', [id]);
  // Keep only the last readable version, in case this upload turns out to be broken.
  const next = await addVersion(sql, user, id, rows[0]!.next, upload);
  await sql.query(`DELETE FROM versions WHERE document_id = $1 AND status <> 'ready' AND id <> $2`, [id, next]);
  await sql.query('UPDATE documents SET name = $2 WHERE id = $1', [id, upload.name]);
  return getDocument(sql, id);
}

export async function restorePrevious(sql: Sql, id: string): Promise<DocumentSummary> {
  await lockDocument(sql, id);
  if (!(await getDocument(sql, id)).canRestorePrevious) {
    throw new AppError('invalid_request', 'There is no earlier version to restore.');
  }
  await sql.query(
    `UPDATE documents d SET current_version_id = p.id, name = p.name
       FROM versions p WHERE d.id = $1 AND p.document_id = d.id AND p.status = 'ready'`,
    [id],
  );
  await sql.query(`DELETE FROM versions WHERE document_id = $1 AND status = 'failed'`, [id]);
  return getDocument(sql, id);
}

/** Cascades remove file, text and embeddings; a trigger erases answers that used them. */
export async function deleteDocument(sql: Sql, id: string): Promise<void> {
  await lockDocument(sql, id);
  await sql.query('DELETE FROM documents WHERE id = $1', [id]);
}

export async function getFile(sql: Sql, id: string): Promise<{ kind: DocumentKind; bytes: Buffer }> {
  const { rows } = await sql.query<{ kind: DocumentKind; bytes: Buffer }>(
    `SELECT v.kind, v.bytes FROM documents d JOIN versions v ON v.id = d.current_version_id WHERE d.id = $1`,
    [id],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

/** Replacing, deleting and saving an answer all take this lock, so they cannot interleave. */
async function lockDocument(sql: Sql, id: string): Promise<void> {
  const { rowCount } = await sql.query('SELECT 1 FROM documents WHERE id = $1 FOR UPDATE', [id]);
  if (!rowCount) throw notFound();
}

async function addVersion(sql: Sql, user: string, document: string, number: number, upload: Upload): Promise<string> {
  const { rows } = await sql.query<{ id: string }>(
    `INSERT INTO versions (user_id, document_id, number, name, kind, sha256, bytes) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [user, document, number, upload.name, upload.kind, sha256(upload.bytes), upload.bytes],
  );
  // From this statement on, the previous version cannot be searched.
  await sql.query('UPDATE documents SET current_version_id = $2 WHERE id = $1', [document, rows[0]!.id]);
  return rows[0]!.id;
}

async function refuseDuplicate(sql: Sql, upload: Upload): Promise<void> {
  const { rows } = await sql.query<{ id: string; name: string }>(
    `SELECT d.id, d.name FROM documents d JOIN versions v ON v.id = d.current_version_id
      WHERE v.sha256 = $1 AND v.status <> 'failed'`,
    [sha256(upload.bytes)],
  );
  if (rows.length > 0) throw new AppError('duplicate', `You already have this exact file: ${rows[0]!.name}.`, rows);
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest();
