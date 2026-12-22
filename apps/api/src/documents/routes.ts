import { LIMITS } from '@app/shared';
import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { userId } from '../auth/routes.js';
import type { Db } from '../db/index.js';
import { AppError, notFound } from '../http/errors.js';
import { rateLimit } from '../http/limits.js';
import type { DetectKind } from '../ingest/types.js';
import { cleanName } from './names.js';
import { addDocument, deleteDocument, getFile, listDocuments, replaceDocument, restorePrevious, type Upload } from './store.js';

const CONTENT_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  text: 'text/plain; charset=utf-8',
};

export const idParam = (req: Request) => {
  const id = z.uuid().safeParse(req.params.id);
  if (!id.success) throw notFound();
  return id.data;
};

export function documentRoutes(db: Db, detectKind: DetectKind, wakeWorker: () => void): Router {
  const router = Router();
  const receive = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.maxUploadBytes, files: 1 }, defParamCharset: 'utf8' }).single('file');
  const uploads = rateLimit(120, 60 * 60_000, (req) => req.res?.locals.user?.id ?? '');

  const readUpload = (req: Request): Upload => {
    if (!req.file) throw new AppError('invalid_request', 'Choose a file to upload.');
    const name = cleanName(req.file.originalname);
    return { name, bytes: req.file.buffer, kind: detectKind(req.file.buffer, name) };
  };

  router.get('/', async (_req, res) => {
    res.json(await db.withUser(userId(res), (sql) => listDocuments(sql)));
  });
  router.post('/', uploads, receive, async (req, res) => {
    const user = userId(res);
    const upload = readUpload(req);
    const document = await db.withUser(user, (sql) => addDocument(sql, user, upload, req.body?.onConflict === 'keep_both'));
    wakeWorker();
    res.status(201).json(document);
  });
  router.post('/:id/versions', uploads, receive, async (req, res) => {
    const user = userId(res);
    const id = idParam(req);
    // Check ownership before saying anything about the file.
    await db.withUser(user, (sql) => getFile(sql, id));
    const upload = readUpload(req);
    const document = await db.withUser(user, (sql) => replaceDocument(sql, user, id, upload));
    wakeWorker();
    res.status(201).json(document);
  });
  router.post('/:id/restore', async (req, res) => {
    res.json(await db.withUser(userId(res), (sql) => restorePrevious(sql, idParam(req))));
  });
  router.delete('/:id', async (req, res) => {
    await db.withUser(userId(res), (sql) => deleteDocument(sql, idParam(req)));
    res.status(204).end();
  });
  router.get('/:id/file', async (req, res) => {
    const file = await db.withUser(userId(res), (sql) => getFile(sql, idParam(req)));
    // The file came from a stranger: never let the browser guess its type or run it as a page.
    res.set({ 'Content-Type': CONTENT_TYPES[file.kind], 'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.send(file.bytes);
  });
  return router;
}
