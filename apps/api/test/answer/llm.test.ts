import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ModelUnavailable, openAiCompatible } from '../../src/answer/llm.js';

let server: Server | undefined;
afterEach(() => { server?.close(); vi.restoreAllMocks(); });

/** A server that gives each reply once, in order, and records the requests. */
async function serve(replies: { status?: number; content?: string }[]) {
  const seen: { response_format: { type: string } }[] = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      seen.push(JSON.parse(body));
      const reply = replies.shift() ?? { status: 500 };
      res.statusCode = reply.status ?? 200;
      res.end(JSON.stringify({ choices: [{ message: { content: reply.content ?? '' } }] }));
    });
  }).listen(0);
  await new Promise((resolve) => server!.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { seen, model: openAiCompatible({ baseUrl, apiKey: 'k', model: 'm', reasoningEffort: undefined, timeoutMs: 2000 }) };
}
const request = { task: 'rewrite' as const, system: 's', user: 'secret document text', schema: z.object({ question: z.string() }) };

describe('openAiCompatible', () => {
  it('returns the validated reply, with or without a code fence', async () => {
    const { model } = await serve([{ content: '{"question":"a"}' }, { content: '```json\n{"question":"b"}\n```' }]);
    expect(await model.complete(request)).toEqual({ question: 'a' });
    expect(await model.complete(request)).toEqual({ question: 'b' });
  });
  it('falls back to plain JSON mode when a server refuses schemas, and remembers', async () => {
    const { model, seen } = await serve([{ status: 400 }, { content: '{"question":"a"}' }, { content: '{"question":"b"}' }]);
    await model.complete(request);
    await model.complete(request);
    expect(seen.map((s) => s.response_format.type)).toEqual(['json_schema', 'json_object', 'json_object']);
  });
  it('keeps using schemas when the request itself was the problem', async () => {
    // Claude refuses json_object, so remembering the wrong mode would break every later question.
    const { model, seen } = await serve([{ status: 400 }, { status: 400 }, { content: '{"question":"b"}' }]);
    await expect(model.complete(request)).rejects.toBeInstanceOf(ModelUnavailable);
    expect(await model.complete(request)).toEqual({ question: 'b' });
    expect(seen.map((s) => s.response_format.type)).toEqual(['json_schema', 'json_object', 'json_schema']);
  });
  it('asks once more after a malformed reply, then gives up', async () => {
    const { model, seen } = await serve([{ content: 'Sure! Here you go' }, { content: '{"wrong":1}' }]);
    await expect(model.complete(request)).rejects.toBeInstanceOf(ModelUnavailable);
    expect(seen).toHaveLength(2);
  });
  it('retries an overloaded server', async () => {
    const { model } = await serve([{ status: 429 }, { content: '{"question":"a"}' }]);
    expect(await model.complete(request)).toEqual({ question: 'a' });
  });
  it('does not retry a refused key, and never logs the prompt', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { model, seen } = await serve([{ status: 401 }]);
    await expect(model.complete(request)).rejects.toBeInstanceOf(ModelUnavailable);
    expect(seen).toHaveLength(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });
});
