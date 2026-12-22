import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { answerRoutes } from './answer/routes.js';
import type { ChatModel } from './answer/llm.js';
import { authRoutes, requireUser } from './auth/routes.js';
import type { Db } from './db/index.js';
import { documentRoutes } from './documents/routes.js';
import { IngestWorker } from './documents/worker.js';
import { errorHandler, notFound } from './http/errors.js';
import { refuseCrossSite } from './http/limits.js';
import type { DetectKind, Embed, Ingest } from './ingest/types.js';

export type Deps = { db: Db; detectKind: DetectKind; ingest: Ingest; embed: Embed; model: ChatModel | null; cookieSecure: boolean };

export function createApp(deps: Deps): { app: Express; worker: IngestWorker } {
  const { db } = deps;
  const worker = new IngestWorker(db, deps.ingest, deps.embed);
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('trust proxy', 1); // exactly one proxy, the web app, sits in front

  app.get('/api/health', async (_req, res) => {
    await db.pool.query('SELECT 1');
    res.json({ ok: true });
  });
  app.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  app.use(refuseCrossSite, cookieParser(), express.json({ limit: '32kb' }));
  app.use('/api/auth', authRoutes(db, { cookieSecure: deps.cookieSecure, answersEnabled: deps.model !== null }));
  app.use('/api/documents', requireUser(db), documentRoutes(db, deps.detectKind, worker.wake));
  app.use('/api', requireUser(db), answerRoutes(db, deps.embed, deps.model));
  app.use((_req, _res, next) => next(notFound()));
  app.use(errorHandler);
  return { app, worker };
}
