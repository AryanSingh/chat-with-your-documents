import { z } from 'zod';

export const LIMITS = {
  maxUploadBytes: 50 * 1024 * 1024,
  maxPages: 1000,
  maxQuestionChars: 2000,
  minPasswordChars: 10,
} as const;

// ---- auth: POST /api/auth/signup | /api/auth/login | /api/auth/logout, GET /api/auth/me
export const Credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(LIMITS.minPasswordChars).max(200),
});
export type Credentials = z.infer<typeof Credentials>;
export type Me = { id: string; email: string; answersEnabled: boolean };

// ---- documents
// GET    /api/documents                     -> DocumentSummary[]
// POST   /api/documents                     multipart: file, onConflict?=keep_both -> 201 DocumentSummary
//                                           409 possible_new_version {candidates} | 409 duplicate {candidates}
// POST   /api/documents/:id/versions        multipart: file -> 201 DocumentSummary (old version unsearchable at once)
// POST   /api/documents/:id/restore         -> DocumentSummary (only after a failed replacement)
// DELETE /api/documents/:id                 -> 204
// GET    /api/documents/:id/file            -> original bytes of the active version
export type DocumentStatus = 'processing' | 'ready' | 'failed';
export type DocumentKind = 'pdf' | 'docx' | 'text';
export type DocumentSummary = {
  id: string;
  name: string;
  kind: DocumentKind;
  version: number;
  status: DocumentStatus;
  /** Plain-language reason when status is failed. */
  failure: string | null;
  /** A failed replacement can be undone while the previous version is retained. */
  canRestorePrevious: boolean;
  pageCount: number | null;
  /** 1-based pages we could not read (scans). Shown to the user. */
  pagesWithoutText: number[];
  /** The document contains text that appears to address an AI. */
  hasAiDirectedText: boolean;
  uploadedAt: string;
};

// ---- conversations
// GET    /api/conversations                 -> ConversationSummary[]
// GET    /api/conversations/:id             -> Conversation
// DELETE /api/conversations/:id             -> 204
// POST   /api/ask                           AskRequest -> AskResponse
export type ConversationSummary = { id: string; title: string; updatedAt: string };

export const AskRequest = z.object({
  conversationId: z.uuid().nullish(),
  question: z.string().trim().min(1).max(LIMITS.maxQuestionChars),
  /** Omit or leave empty to search every document. */
  documentIds: z.array(z.uuid()).max(100).optional(),
  /** 'overview' samples the whole of one document ("What's in this?"). */
  mode: z.enum(['question', 'overview']).default('question'),
});
export type AskRequest = z.input<typeof AskRequest>;

export type Highlight = { page: number; bbox: [number, number, number, number] };
export type Citation = {
  documentId: string;
  documentName: string;
  version: number;
  /** 1-based; null for formats without pages. */
  page: number | null;
  heading: string | null;
  quote: string;
  highlights: Highlight[];
  /** The passage appears to address an AI rather than a reader. */
  aiDirected: boolean;
};
export type Claim = { text: string; citations: Citation[] };

export type AnswerStatus =
  | 'answered'
  | 'not_found'
  /** No LLM configured: citations only, no written answer. */
  | 'quotes_only'
  /** A cited document was deleted; the content has been erased. */
  | 'source_deleted';

export type Answer = {
  status: AnswerStatus;
  claims: Claim[];
  /** Closest passages, for not_found and quotes_only. */
  related: Citation[];
  /** Statements the model wrote that failed verification and were withheld. */
  withheldCount: number;
  /** Documents left out because they were still processing or failed. */
  excludedDocuments: string[];
  /** A cited document now has a newer version. */
  outdated: boolean;
};
export type Message =
  | { id: string; role: 'user'; text: string; createdAt: string }
  | { id: string; role: 'assistant'; answer: Answer; createdAt: string };
export type Conversation = ConversationSummary & { messages: Message[] };
export type AskResponse = { conversationId: string; question: Message; reply: Message };

export type ErrorCode =
  | 'invalid_request'
  | 'unauthenticated'
  | 'invalid_credentials'
  | 'email_taken'
  | 'not_found'
  | 'possible_new_version'
  | 'duplicate'
  | 'unsupported_file'
  | 'file_too_large'
  | 'rate_limited'
  | 'answer_unavailable'
  | 'internal';
export type ErrorBody = {
  error: { code: ErrorCode; message: string; candidates?: { id: string; name: string }[] };
};
