import type { DocumentKind } from '@app/shared';
import type { Db } from '../db/index.js';
import { UnreadableFile, type Chunk, type Embed, type Ingest } from '../ingest/types.js';

const LEASE = '10 minutes';
const MAX_ATTEMPTS = 3;
const EMBED_BATCH = 16;
/** Roughly 1,500 dense pages, or two minutes of work during which others wait. */
const MAX_CHUNKS = 6_000;

/**
 * Turns uploads into searchable chunks. The queue is the versions table itself, so a
 * restart resumes where it stopped and deleting a document also removes its work.
 */
export class IngestWorker {
  paused = false;
  private running: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;
  private readonly stopping = new AbortController();

  constructor(private readonly db: Db, private readonly ingest: Ingest, private readonly embed: Embed) {}

  start(): void {
    // Uploads wake the worker directly; polling picks up retries.
    this.timer = setInterval(() => this.wake(), 15_000);
    // One API process, so at start-up every claim is left over from a crash.
    this.run(async () => {
      await this.db.pool.query('SELECT release_claims()');
      await this.drain();
    });
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.stopping.abort();
    await this.running;
  }

  wake = (): void => {
    if (this.running || this.paused || this.stopping.signal.aborted) return;
    this.run(() => this.drain());
  };

  private run(work: () => Promise<void>): void {
    this.running = work()
      .catch((error: unknown) => console.error('worker error:', error instanceof Error ? error.name : 'unknown'))
      .finally(() => { this.running = null; });
  }

  /** Resolves once nothing is waiting. */
  async idle(): Promise<void> {
    this.wake();
    while (this.running) await this.running;
  }

  private async drain(): Promise<void> {
    while (!this.stopping.signal.aborted && !this.paused) {
      const { rows } = await this.db.pool.query<{ version_id: string; owner_id: string; attempt: number }>(
        'SELECT * FROM claim_next_version($1::interval)', [LEASE]);
      const job = rows[0];
      if (!job) return;
      await this.process(job.version_id, job.owner_id, job.attempt);
    }
  }

  private async process(version: string, user: string, attempt: number): Promise<void> {
    try {
      if (attempt > MAX_ATTEMPTS) throw new UnreadableFile('We tried this file several times and could not process it.');
      const file = await this.db.withUser(user, async (sql) => {
        const { rows } = await sql.query<{ kind: DocumentKind; bytes: Buffer }>('SELECT kind, bytes FROM versions WHERE id = $1', [version]);
        return rows[0];
      });
      if (!file) return; // deleted while queued

      const result = await this.ingest(file.bytes, file.kind, this.stopping.signal);
      if (result.chunks.length === 0) throw new UnreadableFile('We could not find any text in this file.');
      if (result.chunks.length > MAX_CHUNKS) {
        throw new UnreadableFile('This document is too long. The limit is about 1,500 pages of text. Try splitting it into parts.');
      }
      const vectors: number[][] = [];
      // A batch is padded to its longest text, so texts of similar length go together.
      const texts = result.chunks.map((c) => (c.heading ? `${c.heading}\n${c.content}` : c.content));
      const byLength = texts.map((_, i) => i).sort((a, b) => texts[a]!.length - texts[b]!.length);
      for (let i = 0; i < byLength.length; i += EMBED_BATCH) {
        if (!(await this.renew(version, user))) return; // deleted or replaced meanwhile
        const batch = byLength.slice(i, i + EMBED_BATCH);
        const embedded = await this.embed(batch.map((at) => texts[at]!), 'passage');
        for (const [n, at] of batch.entries()) vectors[at] = embedded[n]!;
        this.stopping.signal.throwIfAborted();
      }
      await this.publish(version, user, result, vectors);
    } catch (error) {
      // A restart is not the file's fault, so it does not count as an attempt.
      if (this.stopping.signal.aborted) return this.release(version, user, 1);
      if (!(error instanceof UnreadableFile)) {
        console.error('ingest failed:', error instanceof Error ? error.name : 'unknown');
        if (attempt < MAX_ATTEMPTS) return this.release(version, user);
      }
      const reason = error instanceof UnreadableFile ? error.message : 'We could not read this file. It may be damaged.';
      await this.db.withUser(user, (sql) => sql.query(`UPDATE versions SET status = 'failed', failure = $2 WHERE id = $1`, [version, reason]));
    }
  }

  private async renew(version: string, user: string): Promise<boolean> {
    const { rowCount } = await this.db.withUser(user, (sql) =>
      sql.query('UPDATE versions SET locked_until = now() + $2::interval WHERE id = $1', [version, LEASE]));
    return rowCount === 1;
  }

  private async release(version: string, user: string, refund = 0): Promise<void> {
    await this.db.withUser(user, (sql) => sql.query('UPDATE versions SET locked_until = NULL, attempts = attempts - $2 WHERE id = $1', [version, refund]));
  }

  /** New text appears and old text disappears in the same transaction. */
  private async publish(version: string, user: string, result: Awaited<ReturnType<Ingest>>, vectors: number[][]): Promise<void> {
    await this.db.withUser(user, async (sql) => {
      // Same lock order as replace and delete: the document first.
      const current = await sql.query<{ id: string }>('SELECT id FROM documents WHERE current_version_id = $1 FOR UPDATE', [version]);
      const document = current.rows[0]?.id;
      if (!document) return;

      for (let i = 0; i < result.chunks.length; i += 200) {
        const rows = result.chunks.slice(i, i + 200).map((c, n) => toRow(c, vectors[i + n]!));
        await sql.query(
          `INSERT INTO chunks (user_id, version_id, ordinal, page_start, page_end, heading, kind, content, lines, ai_directed, embedding)
           SELECT $1, $2, ordinal, page_start, page_end, heading, kind, content, lines, ai_directed, embedding::vector
             FROM jsonb_to_recordset($3::jsonb) AS r(ordinal int, page_start int, page_end int, heading text, kind text,
                                                     content text, lines jsonb, ai_directed boolean, embedding text)`,
          [user, version, JSON.stringify(rows)],
        );
      }
      await sql.query(
        `UPDATE versions SET status = 'ready', page_count = $2, pages_without_text = $3, locked_until = NULL WHERE id = $1`,
        [version, result.pageCount, result.pagesWithoutText],
      );
      await sql.query('DELETE FROM versions WHERE document_id = $1 AND id <> $2', [document, version]);
    });
  }
}

const toRow = (c: Chunk, vector: number[]) => ({
  ordinal: c.ordinal, page_start: c.pageStart, page_end: c.pageEnd, heading: c.heading, kind: c.kind,
  content: c.content, lines: c.lines, ai_directed: c.aiDirected, embedding: `[${vector.join(',')}]`,
});
