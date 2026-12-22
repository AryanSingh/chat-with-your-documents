import type { RequestHandler } from 'express';
import { AppError } from './errors.js';

/** Fixed-window counter. In memory on purpose: v1 runs as one process. */
export function rateLimit(max: number, windowMs: number, key: (req: Parameters<RequestHandler>[0]) => string): RequestHandler {
  const hits = new Map<string, { count: number; resetsAt: number }>();
  return (req, _res, next) => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetsAt < now) hits.delete(k);
    const id = key(req);
    const entry = hits.get(id);
    if (!entry || entry.resetsAt < now) {
      hits.set(id, { count: 1, resetsAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) return next(new AppError('rate_limited', 'Too many attempts. Please wait a few minutes and try again.'));
    next();
  };
}

/** Browsers label cross-site requests; refuse those that would change something. */
export const refuseCrossSite: RequestHandler = (req, _res, next) => {
  const site = req.get('sec-fetch-site');
  const safe = req.method === 'GET' || req.method === 'HEAD' || !site || site === 'same-origin' || site === 'none';
  next(safe ? undefined : new AppError('invalid_request', 'Cross-site requests are not allowed.'));
};
