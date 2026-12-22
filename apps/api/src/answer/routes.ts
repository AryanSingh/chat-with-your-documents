import { AskRequest, type AskResponse } from '@app/shared';
import { Router } from 'express';
import { userId } from '../auth/routes.js';
import type { Db } from '../db/index.js';
import { idParam } from '../documents/routes.js';
import { AppError } from '../http/errors.js';
import { rateLimit } from '../http/limits.js';
import type { Embed } from '../ingest/types.js';
import { ask } from './ask.js';
import { deleteConversation, listConversations, readConversation } from './history.js';
import type { ChatModel } from './llm.js';

export function answerRoutes(db: Db, embed: Embed, model: ChatModel | null): Router {
  const router = Router();
  const who = (req: Parameters<Parameters<typeof rateLimit>[2]>[0]) => req.res?.locals.user?.id ?? '';
  const burst = rateLimit(30, 5 * 60_000, who);
  const daily = rateLimit(300, 24 * 60 * 60_000, who); // each question costs money

  router.post('/ask', burst, daily, async (req, res) => {
    const user = userId(res);
    const input = AskRequest.parse(req.body);
    if (input.mode === 'overview' && input.documentIds?.length !== 1) {
      throw new AppError('invalid_request', 'Choose one document for an overview.');
    }
    const conversationId = await ask({ db, embed, model }, user, input);
    const { messages } = await db.withUser(user, (sql) => readConversation(sql, conversationId));
    const [question, reply] = messages.slice(-2);
    const body: AskResponse = { conversationId, question: question!, reply: reply! };
    res.json(body);
  });
  router.get('/conversations', async (_req, res) => {
    res.json(await db.withUser(userId(res), listConversations));
  });
  router.get('/conversations/:id', async (req, res) => {
    res.json(await db.withUser(userId(res), (sql) => readConversation(sql, idParam(req))));
  });
  router.delete('/conversations/:id', async (req, res) => {
    await db.withUser(userId(res), (sql) => deleteConversation(sql, idParam(req)));
    res.status(204).end();
  });
  return router;
}
