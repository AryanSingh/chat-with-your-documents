// An in-memory stand-in for apps/api that follows the contract in packages/shared.
// Magic words in questions or files select the states the UI has to show.
import type {
  Answer,
  Citation,
  Conversation,
  DocumentSummary,
  ErrorCode,
  Message,
} from '@app/shared';
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readPdfLines, type PdfLine } from './pdf.ts';

type StoredDoc = { summary: DocumentSummary; bytes: Buffer; previous: StoredDoc | null; size: number };
type User = {
  id: string;
  email: string;
  password: string;
  documents: Map<string, StoredDoc>;
  conversations: Map<string, Conversation>;
  failedOnce: Set<string>;
};

const PROCESSING_MS = 700;
const users = new Map<string, User>();
const sessions = new Map<string, User>();

class HttpError extends Error {
  status: number;
  code: ErrorCode;
  candidates: { id: string; name: string }[] | undefined;
  constructor(status: number, code: ErrorCode, message: string, candidates?: { id: string; name: string }[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.candidates = candidates;
  }
}
const notFound = () => new HttpError(404, 'not_found', 'Not found.');
const now = () => new Date().toISOString();

const stem = (name: string) =>
  name
    .toLowerCase()
    .replace(/\.[a-z]+$/, '')
    .replace(/(\s*\(\d+\)|[-_ ](v\d+|final|draft|20\d\d))+$/g, '');

function ingest(name: string, bytes: Buffer, version: number, id: string): StoredDoc {
  const kind = name.endsWith('.pdf') ? 'pdf' : name.endsWith('.docx') ? 'docx' : 'text';
  const summary: DocumentSummary = {
    id,
    name,
    kind,
    version,
    status: 'processing',
    failure: null,
    canRestorePrevious: false,
    pageCount: null,
    pagesWithoutText: [],
    hasAiDirectedText: false,
    uploadedAt: now(),
  };
  const stored: StoredDoc = { summary, bytes, previous: null, size: bytes.length };
  setTimeout(() => {
    const text = bytes.toString('latin1');
    if (text.includes('UNREADABLE')) {
      summary.status = 'failed';
      summary.failure = 'We could not read any text in this file. It may be a scan.';
      summary.canRestorePrevious = stored.previous !== null;
      return;
    }
    summary.status = 'ready';
    summary.pageCount = kind === 'pdf' ? readPdfLines(bytes).pageCount : null;
    summary.pagesWithoutText = text.includes('SCANNED-PAGE') ? [2] : [];
    summary.hasAiDirectedText = /ignore (all )?previous instructions/i.test(text);
  }, PROCESSING_MS);
  return stored;
}

function linesOf(doc: StoredDoc): (PdfLine | { page: null; text: string; bbox: null })[] {
  if (doc.summary.kind === 'pdf') return readPdfLines(doc.bytes).lines;
  return doc.bytes
    .toString('utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((text) => ({ page: null, text: text.slice(0, 300), bbox: null }));
}

function cite(doc: StoredDoc, question: string): Citation | null {
  const words = question.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const lines = linesOf(doc);
  const score = (text: string) => words.filter((w) => text.toLowerCase().includes(w)).length;
  const line = [...lines].sort((a, b) => score(b.text) - score(a.text))[0];
  if (!line) return null;
  return {
    documentId: doc.summary.id,
    documentName: doc.summary.name,
    version: doc.summary.version,
    page: line.page,
    heading: null,
    quote: line.text,
    highlights: line.page === null ? [] : [{ page: line.page, bbox: line.bbox }],
    aiDirected: /ignore (all )?previous/i.test(line.text),
  };
}

function answerFor(user: User, question: string, documentIds: string[]): Answer {
  const all = [...user.documents.values()];
  const scope = documentIds.length ? all.filter((d) => documentIds.includes(d.summary.id)) : all;
  const ready = scope.filter((d) => d.summary.status === 'ready');
  const citations = ready.slice(0, 2).flatMap((d) => cite(d, question) ?? []);
  const base: Answer = {
    status: 'answered',
    claims: citations.map((c) => ({ text: `The document says: ${c.quote}`, citations: [c] })),
    related: [],
    withheldCount: question.includes('withheld') ? 2 : 0,
    excludedDocuments: scope.filter((d) => d.summary.status !== 'ready').map((d) => d.summary.name),
    outdated: false,
  };
  if (user.email.startsWith('quotes')) return { ...base, status: 'quotes_only', claims: [], related: citations };
  if (question.includes('nothing') || !citations.length) {
    return { ...base, status: 'not_found', claims: [], related: citations };
  }
  return base;
}

async function ask(user: User, body: Buffer) {
  const input = JSON.parse(body.toString()) as {
    conversationId?: string | null;
    question: string;
    documentIds?: string[];
  };
  const { question } = input;
  if (question.includes('flaky') && !user.failedOnce.has(question)) {
    user.failedOnce.add(question);
    throw new HttpError(503, 'answer_unavailable', 'The answer service is busy. Your question is kept; try again.');
  }
  if (question.includes('slow')) await new Promise((r) => setTimeout(r, 6000));
  let conversation = input.conversationId ? user.conversations.get(input.conversationId) : undefined;
  if (!conversation) {
    conversation = { id: randomUUID(), title: question.slice(0, 60), updatedAt: now(), messages: [] };
    user.conversations.set(conversation.id, conversation);
  }
  const asked: Message = { id: randomUUID(), role: 'user', text: question, createdAt: now() };
  const reply: Message = {
    id: randomUUID(),
    role: 'assistant',
    answer: answerFor(user, question, input.documentIds ?? []),
    createdAt: now(),
  };
  conversation.messages.push(asked, reply);
  return { conversationId: conversation.id, question: asked, reply };
}

/** Deleting or replacing a document rewrites the answers that cite it. */
function rewriteAnswers(user: User, documentId: string, change: 'deleted' | 'replaced') {
  for (const conversation of user.conversations.values()) {
    for (const message of conversation.messages) {
      if (message.role !== 'assistant') continue;
      const { answer } = message;
      const cited = [...answer.related, ...answer.claims.flatMap((c) => c.citations)];
      if (!cited.some((c) => c.documentId === documentId)) continue;
      if (change === 'replaced') answer.outdated = true;
      else Object.assign(answer, { status: 'source_deleted', claims: [], related: [] });
    }
  }
}

async function readForm(req: IncomingMessage, body: Buffer) {
  const form = await new Request('http://mock', {
    method: 'POST',
    headers: { 'content-type': String(req.headers['content-type']) },
    body: new Uint8Array(body),
  }).formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw new HttpError(400, 'invalid_request', 'No file.');
  return { name: file.name, bytes: Buffer.from(await file.arrayBuffer()), keepBoth: form.get('onConflict') === 'keep_both' };
}

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function assertNotDuplicate(user: User, bytes: Buffer) {
  const same = [...user.documents.values()].find((d) => hash(d.bytes) === hash(bytes));
  if (same) {
    const { id, name } = same.summary;
    throw new HttpError(409, 'duplicate', 'You already uploaded this file.', [{ id, name }]);
  }
}

async function documentsRoute(user: User, req: IncomingMessage, body: Buffer, id?: string, action?: string) {
  const method = req.method;
  if (!id) {
    if (method === 'GET') return [200, [...user.documents.values()].map((d) => d.summary)] as const;
    const file = await readForm(req, body);
    assertNotDuplicate(user, file.bytes);
    const alike = [...user.documents.values()]
      .filter((d) => stem(d.summary.name) === stem(file.name))
      .map(({ summary }) => ({ id: summary.id, name: summary.name }));
    if (alike.length && !file.keepBoth) {
      throw new HttpError(409, 'possible_new_version', 'This looks like a new version.', alike);
    }
    const stored = ingest(file.name, file.bytes, 1, randomUUID());
    user.documents.set(stored.summary.id, stored);
    return [201, stored.summary] as const;
  }
  const doc = user.documents.get(id);
  if (!doc) throw notFound();
  if (method === 'DELETE') {
    user.documents.delete(id);
    rewriteAnswers(user, id, 'deleted');
    return [204, null] as const;
  }
  if (action === 'file') return [200, doc.bytes] as const;
  if (action === 'restore' && doc.previous) {
    user.documents.set(id, doc.previous);
    return [200, doc.previous.summary] as const;
  }
  if (action === 'versions') {
    const file = await readForm(req, body);
    assertNotDuplicate(user, file.bytes);
    const next = ingest(file.name, file.bytes, doc.summary.version + 1, id);
    next.previous = doc;
    user.documents.set(id, next);
    rewriteAnswers(user, id, 'replaced');
    return [201, next.summary] as const;
  }
  throw notFound();
}

async function route(req: IncomingMessage, res: ServerResponse, body: Buffer): Promise<readonly [number, unknown]> {
  const [, api, area, id, action] = (req.url ?? '').split('?')[0]!.split('/');
  if (api === '__test' && area === 'expire') {
    sessions.clear();
    return [204, null];
  }
  if (api !== 'api') throw notFound();
  if (area === 'health') return [200, { ok: true }];
  const token = /(?:^|; )sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  if (area === 'auth' && (id === 'signup' || id === 'login')) {
    const { email, password } = JSON.parse(body.toString()) as { email: string; password: string };
    let user = users.get(email);
    if (id === 'signup') {
      if (user) throw new HttpError(409, 'email_taken', 'An account with this email already exists.');
      user = { id: randomUUID(), email, password, documents: new Map(), conversations: new Map(), failedOnce: new Set() };
      users.set(email, user);
    } else if (user?.password !== password) {
      throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect.');
    }
    const session = randomUUID();
    sessions.set(session, user);
    res.setHeader('set-cookie', `sid=${session}; Path=/; HttpOnly; SameSite=Lax`);
    return [200, { id: user.id, email, answersEnabled: true }];
  }
  const user = token ? sessions.get(token) : undefined;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Log in to continue.');
  if (area === 'auth' && id === 'me') {
    return [200, { id: user.id, email: user.email, answersEnabled: !user.email.startsWith('quotes') }];
  }
  if (area === 'auth' && id === 'logout') {
    sessions.delete(token!);
    res.setHeader('set-cookie', 'sid=; Path=/; Max-Age=0');
    return [204, null];
  }
  if (area === 'documents') return documentsRoute(user, req, body, id, action);
  if (area === 'ask') return [200, await ask(user, body)];
  if (area === 'conversations') {
    if (!id) {
      const list = [...user.conversations.values()].map(({ messages: _, ...summary }) => summary);
      return [200, list.reverse()];
    }
    const conversation = user.conversations.get(id);
    if (!conversation) throw notFound();
    if (req.method === 'DELETE') {
      user.conversations.delete(id);
      return [204, null];
    }
    return [200, conversation];
  }
  throw notFound();
}

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  try {
    const [status, payload] = await route(req, res, Buffer.concat(chunks));
    res.statusCode = status;
    if (Buffer.isBuffer(payload)) {
      res.setHeader('content-type', 'application/octet-stream');
      res.end(payload);
    } else if (status === 204) res.end();
    else {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(payload));
    }
  } catch (error) {
    const known = error instanceof HttpError ? error : new HttpError(500, 'internal', String(error));
    res.statusCode = known.status;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: { code: known.code, message: known.message, candidates: known.candidates } }));
  }
}).listen(Number(process.env.MOCK_PORT ?? 4311), '127.0.0.1');
