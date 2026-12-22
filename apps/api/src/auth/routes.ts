import { createHash, randomBytes } from 'node:crypto';
import { Credentials, type Me } from '@app/shared';
import { Router, type CookieOptions, type RequestHandler, type Response } from 'express';
import type { Db } from '../db/index.js';
import { AppError } from '../http/errors.js';
import { rateLimit } from '../http/limits.js';
import { checkPassword, hashPassword } from './passwords.js';

const COOKIE = 'session';
const SESSION_DAYS = 30;
const digest = (token: string) => createHash('sha256').update(token).digest();

declare module 'express-serve-static-core' {
  interface Locals {
    user?: { id: string; email: string };
  }
}

export function userId(res: Response): string {
  const id = res.locals.user?.id;
  if (!id) throw new AppError('unauthenticated', 'Please sign in.');
  return id;
}

export function requireUser(db: Db): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[COOKIE];
    if (typeof token === 'string' && token) {
      const found = await db.pool.query<{ id: string; email: string }>(
        `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [digest(token)],
      );
      if (found.rows[0]) {
        res.locals.user = found.rows[0];
        return next();
      }
    }
    throw new AppError('unauthenticated', 'Please sign in.');
  };
}

export function authRoutes(db: Db, options: { cookieSecure: boolean; answersEnabled: boolean }): Router {
  const router = Router();
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: options.cookieSecure, path: '/' };
  const perIp = rateLimit(50, 15 * 60_000, (req) => req.ip ?? '');
  const perAccount = rateLimit(10, 15 * 60_000, (req) => String(req.body?.email ?? '').trim().toLowerCase());

  async function signIn(res: Response, user: { id: string; email: string }) {
    const token = randomBytes(32).toString('base64url');
    await db.pool.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.pool.query(`INSERT INTO sessions VALUES ($1, $2, now() + make_interval(days => $3))`, [digest(token), user.id, SESSION_DAYS]);
    res.cookie(COOKIE, token, { ...cookie, maxAge: SESSION_DAYS * 86_400_000 });
    const me: Me = { ...user, answersEnabled: options.answersEnabled };
    res.json(me);
  }

  router.post('/signup', perIp, async (req, res) => {
    const { email, password } = Credentials.parse(req.body);
    const created = await db.pool.query<{ id: string; email: string }>(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id, email`,
      [email, await hashPassword(password)],
    );
    if (!created.rows[0]) throw new AppError('email_taken', 'An account with this email already exists. Try logging in.');
    res.status(201);
    await signIn(res, created.rows[0]);
  });

  router.post('/login', perIp, perAccount, async (req, res) => {
    const { email, password } = Credentials.parse(req.body);
    const found = await db.pool.query<{ id: string; email: string; password_hash: string }>(
      'SELECT id, email, password_hash FROM users WHERE email = $1',
      [email],
    );
    const user = found.rows[0];
    if (!(await checkPassword(password, user?.password_hash)) || !user) {
      throw new AppError('invalid_credentials', 'That email and password do not match.');
    }
    await signIn(res, { id: user.id, email: user.email });
  });

  router.post('/logout', async (req, res) => {
    const token: unknown = req.cookies?.[COOKIE];
    if (typeof token === 'string') await db.pool.query('DELETE FROM sessions WHERE token_hash = $1', [digest(token)]);
    res.clearCookie(COOKIE, cookie).status(204).end();
  });

  router.get('/me', requireUser(db), (_req, res) => {
    const me: Me = { ...res.locals.user!, answersEnabled: options.answersEnabled };
    res.json(me);
  });
  return router;
}
