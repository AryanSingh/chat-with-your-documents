import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { After, AfterAll, Before, BeforeAll, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber';
import type { Answer, AskResponse, DocumentSummary, ErrorBody } from '@app/shared';
import pg from 'pg';
import { createApp } from '../../src/app.js';
import { connect, migrate, type Db } from '../../src/db/index.js';
import type { IngestWorker } from '../../src/documents/worker.js';
import { detectKind, ingest } from '../../src/ingest/index.js';
import { ScriptedModel } from './model.js';

setDefaultTimeout(60_000);

const ADMIN = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:55440/postgres';
const NAME = `docchat_bdd_${randomBytes(6).toString('hex')}`;
let admin: pg.Client;
let owner: pg.Pool;
let db: Db;

BeforeAll(async () => {
  admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${NAME}`);
  const url = new URL(ADMIN);
  url.pathname = NAME;
  // Workers run in parallel and share one server, where the "app" role is common to every database.
  await admin.query('SELECT pg_advisory_lock(1)');
  await migrate(url.toString(), 'app-test');
  await admin.query('SELECT pg_advisory_unlock(1)');
  owner = new pg.Pool({ connectionString: url.toString() });
  owner.on('error', () => undefined); // dropping the database at the end closes idle connections
  url.username = 'app';
  url.password = 'app-test';
  db = connect(url.toString());
});
AfterAll(async () => {
  db.pool.removeAllListeners('error').on('error', () => undefined);
  await db.close();
  await owner.end();
  await admin.query(`DROP DATABASE ${NAME} WITH (FORCE)`);
  await admin.end();
});

/** Word-hash vectors: deterministic and fast. The real embedding model has its own tests. */
export const embed = async (texts: string[]) =>
  texts.map((text) => {
    const v = new Array<number>(384).fill(0.001);
    for (const word of text.toLowerCase().match(/\w+/g) ?? []) v[createHash('md5').update(word).digest().readUInt16LE() % 384]! += 1;
    const length = Math.hypot(...v);
    return v.map((x) => x / length);
  });

export type Reply<T = unknown> = { status: number; raw: string; body: T };
export type Person = { cookie: string; documents: Map<string, string>; conversation: string | null };

export class AppWorld extends World {
  model = new ScriptedModel();
  modelConfigured = true;
  worker!: IngestWorker;
  people = new Map<string, Person>();
  current = 'me';
  last!: Reply;
  scope: string[] | undefined;
  /** Holds the worker inside a job until the server is stopped, to test restarts. */
  slowEmbedding = false;
  private embedding = false;
  private stopping = false;
  private server!: Server;

  get db() { return db; }
  get owner() { return owner; }
  get me(): Person { return this.people.get(this.current)!; }
  get answer(): Answer {
    const reply = (this.last.body as AskResponse).reply;
    if (reply?.role !== 'assistant') throw new Error(`no answer in: ${this.last.raw}`);
    return reply.answer;
  }

  async start(): Promise<void> {
    const { app, worker } = createApp({ db, detectKind, ingest, embed: this.embed, model: this.modelConfigured ? this.model : null, cookieSecure: false });
    this.worker = worker;
    this.server = app.listen(0);
    await once(this.server, 'listening');
  }
  private embed = async (texts: string[]) => {
    this.embedding = true;
    while (this.slowEmbedding && !this.stopping) await new Promise((resolve) => setTimeout(resolve, 5));
    this.embedding = false;
    return embed(texts);
  };
  async embeddingStarted(): Promise<void> {
    while (!this.embedding) await new Promise((resolve) => setTimeout(resolve, 5));
  }
  async stop(): Promise<void> {
    this.worker.paused = false;
    const stopped = this.worker.stop();
    this.stopping = true;
    await stopped;
    this.stopping = false;
    await new Promise((resolve) => this.server.close(resolve));
  }

  async call<T>(method: string, path: string, body?: unknown, as = this.current): Promise<Reply<T>> {
    const form = body instanceof FormData;
    const response = await fetch(`http://127.0.0.1:${(this.server.address() as AddressInfo).port}/api${path}`, {
      method,
      headers: { cookie: this.people.get(as)?.cookie ?? '', connection: 'close', ...(body !== undefined && !form && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: form ? body : JSON.stringify(body) }),
    });
    const raw = await response.text();
    const cookie = response.headers.getSetCookie()[0]?.split(';')[0];
    if (cookie && !this.people.has(as)) this.people.set(as, { cookie, documents: new Map(), conversation: null });
    return { status: response.status, raw, body: (raw.startsWith('{') || raw.startsWith('[') ? JSON.parse(raw) : null) as T };
  }

  async signUp(name: string): Promise<void> {
    const reply = await this.call('POST', '/auth/signup', { email: `${name}@example.com`, password: 'correct horse battery' }, name);
    if (reply.status !== 201) throw new Error(reply.raw);
    this.current = name;
  }

  async upload(name: string, content: string | Uint8Array<ArrayBuffer>, options: { replaces?: string; keepBoth?: boolean; wait?: boolean } = {}): Promise<Reply> {
    const form = new FormData();
    if (options.keepBoth) form.set('onConflict', 'keep_both');
    form.set('file', new Blob([content]), name);
    const path = options.replaces ? `/documents/${this.me.documents.get(options.replaces)}/versions` : '/documents';
    this.last = await this.call<DocumentSummary>('POST', path, form);
    if (this.last.status === 201) this.me.documents.set(options.replaces ?? name, (this.last.body as DocumentSummary).id);
    if (options.wait !== false) await this.worker.idle();
    return this.last;
  }

  async ask(question: string): Promise<void> {
    this.model.sent = [];
    this.last = await this.call<AskResponse>('POST', '/ask', { question, conversationId: this.me.conversation, documentIds: this.scope });
    if (this.last.status === 200) this.me.conversation = (this.last.body as AskResponse).conversationId;
  }

  async document(name: string): Promise<DocumentSummary> {
    const { body } = await this.call<DocumentSummary[]>('GET', '/documents');
    const found = body.find((d) => d.id === this.me.documents.get(name));
    if (!found) throw new Error(`${name} is not listed`);
    return found;
  }

  get errorCode() { return (this.last.body as ErrorBody).error?.code; }

  /** Every table holding this text in any column, including inside stored files. */
  async tablesContaining(text: string): Promise<string[]> {
    const tables = await owner.query<{ name: string }>(`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'`);
    const hits: string[] = [];
    for (const { name } of tables.rows) {
      const { rows } = await owner.query<{ hit: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM ${name} t WHERE strpos(lower(t::text), lower($1)) > 0 OR strpos(t::text, $2) > 0) AS hit`,
        [text, Buffer.from(text).toString('hex')]);
      if (rows[0]!.hit) hits.push(name);
    }
    return hits;
  }
}
setWorldConstructor(AppWorld);

Before(async function (this: AppWorld) {
  await owner.query('TRUNCATE users CASCADE');
  await this.start();
});
After(async function (this: AppWorld) {
  await this.stop();
});
