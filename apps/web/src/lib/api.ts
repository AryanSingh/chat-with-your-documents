import type {
  AskRequest,
  AskResponse,
  Conversation,
  ConversationSummary,
  Credentials,
  DocumentSummary,
  Me,
} from '@app/shared';
import { ApiError } from './api-error';

const ME = '/api/auth/me';

/** A full page load drops every piece of client state, which is what sign-out and expiry both need. */
function leaveForLogin(path: string) {
  // The first check on arrival failing just means "not logged in"; anything later means it lapsed.
  window.location.assign(path === ME ? '/login' : '/login?expired=1');
}

const isCredentialsCall = (path: string) => path === '/api/auth/login' || path === '/api/auth/signup';

function failure(path: string, status: number, body: unknown): ApiError {
  if (status === 401 && !isCredentialsCall(path)) leaveForLogin(path);
  return ApiError.from(status, body);
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...init });
  if (!response.ok) throw failure(path, response.status, await response.json().catch(() => null));
  return response;
}

const json = async <T>(path: string, init?: RequestInit): Promise<T> =>
  (await (await send(path, init)).json()) as T;

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export type Progress = (fraction: number) => void;

/** XMLHttpRequest because fetch cannot report upload progress. */
function upload(path: string, form: FormData, onProgress: Progress): Promise<DocumentSummary> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as DocumentSummary);
      else reject(failure(path, xhr.status, xhr.response));
    };
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(form);
  });
}

const formWith = (file: File, extra: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(extra)) form.set(key, value);
  form.set('file', file);
  return form;
};

const doc = (id: string) => `/api/documents/${encodeURIComponent(id)}`;
const conversation = (id: string) => `/api/conversations/${encodeURIComponent(id)}`;

export const api = {
  me: () => json<Me>(ME),
  login: (credentials: Credentials) => send('/api/auth/login', post(credentials)),
  signup: (credentials: Credentials) => send('/api/auth/signup', post(credentials)),
  logout: () => send('/api/auth/logout', { method: 'POST' }),

  documents: () => json<DocumentSummary[]>('/api/documents'),
  upload: (file: File, keepBoth: boolean, onProgress: Progress) =>
    upload('/api/documents', formWith(file, keepBoth ? { onConflict: 'keep_both' } : {}), onProgress),
  replace: (id: string, file: File, onProgress: Progress) =>
    upload(`${doc(id)}/versions`, formWith(file), onProgress),
  restore: (id: string) => json<DocumentSummary>(`${doc(id)}/restore`, { method: 'POST' }),
  remove: (id: string) => send(doc(id), { method: 'DELETE' }),
  file: async (id: string) => new Uint8Array(await (await send(`${doc(id)}/file`)).arrayBuffer()),

  conversations: () => json<ConversationSummary[]>('/api/conversations'),
  conversation: (id: string) => json<Conversation>(conversation(id)),
  removeConversation: (id: string) => send(conversation(id), { method: 'DELETE' }),
  ask: (request: AskRequest) => json<AskResponse>('/api/ask', post(request)),
};
