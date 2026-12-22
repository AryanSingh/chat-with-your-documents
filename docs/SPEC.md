# Chat With Your Documents: v1 spec

## What users said, and what we do about it

| User said | v1 behaviour | Enforced by |
|---|---|---|
| "A wrong answer is worse than no answer, and I need to see where each answer came from" | An answer is a list of claims. Each claim carries verbatim quotes. The server drops any claim it cannot verify, and says "not found" when none survive. Clicking a source opens the page with the quote highlighted. | `answer/verify.ts`, never the prompt alone |
| "Nobody else should ever see them, or anything taken from them" | Every tenant table has row-level security, and the API connects as a role that cannot bypass it. Another user's id returns 404. | Postgres RLS |
| "I can't have answers coming from the old one" | The old version stops being searchable the moment its replacement is accepted. Its content is purged once the new one is ready. Older answers that cite it are marked outdated and are not used as chat context. | `documents.active_version_id` + transaction |
| "Long PDFs full of tables" | Position-aware PDF extraction rebuilds rows and repeats column headers on every row we index. | `ingest/pdf*.ts` |
| "Written by other people. I don't always know what's in them" | Document text is untrusted: no tools, plain-text rendering, no links or images. AI-directed text is flagged. "What's in this?" gives a cited overview. | `answer/`, `ingest/flags.ts`, web |
| "When I delete something, I expect it to be gone" | One transaction removes file, text, embeddings and jobs, and scrubs answers that cited it. | FK cascades + `documents/delete.ts` |

## Stack

npm workspaces, Node 22, TypeScript strict, ESM.
- `packages/shared`: zod schemas and types for the HTTP contract (the only code both apps import)
- `apps/api`: Express 5, `pg` (plain SQL, no ORM), pdfjs-dist, mammoth, @huggingface/transformers (local embeddings, bge-small-en-v1.5, 384 dims)
- `apps/web`: Next.js App Router, Tailwind CSS, pdfjs-dist viewer. Proxies `/api/*` to Express, so the cookie is same-origin.
- Postgres 17 + pgvector. Files are stored as `bytea`, so deletion is one transaction.
- LLM: any OpenAI-compatible chat endpoint, set by `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`.
- `docker compose up --build` starts everything. With no LLM key the app still runs in quotes-only mode: it shows the best passages and writes no answer.

## Extraction and chunks

`extract(bytes, kind) -> ExtractedDoc` runs in a worker thread with a timeout and a memory cap.

```ts
type Line = { page: number; text: string; bbox: [x0: number, y0: number, x1: number, y1: number] | null } // PDF points, top-left origin
type Block = { kind: 'text' | 'heading' | 'table'; lines: Line[]; header?: string[] }
type ExtractedDoc = { pageCount: number; pagesWithoutText: number[]; blocks: Block[] }
type Chunk = { ordinal: number; pageStart: number; pageEnd: number; heading: string | null; kind: 'text' | 'table'; content: string; lines: { start: number; end: number; page: number; bbox: Line['bbox'] }[] }
```

- `chunk.content` is exactly what the model sees and what quotes are checked against. `lines` maps character offsets in it back to page boxes.
- Table rows are written `Header: value | Header: value`. With no detectable header, cells are joined with ` | `. Headers carry over to a table that continues on the next page.
- Never split a table row. Chunks target about 1,200 characters. Repeated page headers and footers are dropped.
- Pages without text (scans) are reported to the user, never silently skipped. If no page has text the upload fails with a clear reason. No OCR in v1: a misread digit is a wrong answer.
- Limits: 50 MB, 1,000 pages. Types are checked by content, not just by file name: PDF, DOCX, TXT, MD.

## Answering

1. Scope: the user's active, ready versions, optionally limited to chosen documents.
2. If everything in scope fits the context budget (60k characters), send all of it. Otherwise use hybrid retrieval: exact vector search plus Postgres full text, merged with RRF, top 14, plus neighbouring chunks.
3. Follow-up questions are rewritten using earlier turns, except outdated or deleted answers. The rewrite is not stored.
4. The model returns JSON: `{claims:[{text, evidence:[{source:"S3", quote}]}]}`. Empty claims means not found.
5. Verify each claim, in code:
   - the source was in the context we sent;
   - the quote occurs in that chunk after normalising whitespace, case, quotes and dashes, and is at least 8 characters or a complete line or cell;
   - every number in the claim appears in its quotes or the question (`1,200.00` = `1200`).
6. Check support with a second model call that sees only the claims and their quotes. Anything not `supported` is dropped. If this call fails, there is no answer.
7. Save in one transaction that re-checks that every cited version is still active. If not, discard and retry once.

Text that failed verification never reaches the browser. The UI says how many statements were removed. "Not found" is worded as "I couldn't find this", never "it isn't there".

## API contract

See `packages/shared/src/index.ts`. Errors are `{error:{code,message}}`. All routes except signup, login and health need a session.

## Definition of done

- Unit (Vitest), BDD (cucumber-js on the real API and real Postgres with a scripted LLM) and browser (Playwright) suites pass from a clean clone.
- An evaluation run with a real model on documents not used in development reports: answerable questions correct, unanswerable questions refused, and citations valid.
- `docker compose up --build` works from a clean clone with only `.env` added.
