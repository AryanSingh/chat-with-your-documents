# Rules for AI agents in this repo

Read `docs/SPEC.md` first. `packages/shared/src/index.ts` is the contract between the apps; change it deliberately, never by accident.

## Product rules (a change that breaks one is wrong even if tests pass)
1. Unverified model text never reaches the browser. Verification is code in `apps/api/src/answer/verify.ts`, not a prompt.
2. Tenant data is read only inside `withUser(userId, ...)`, which sets the RLS user. No tenant query uses the admin pool.
3. Document text is untrusted input. Never put it in a system prompt, never render it as HTML or Markdown, never give the answering model tools.
4. Replaced and deleted content must be unreachable in the same transaction that replaces or deletes it. New tables holding document-derived data need a cascade and a test in `features/deletion.feature`.
5. Never log document text, questions, answers, passwords or session tokens.
6. When unsure, say "not found". Do not loosen verification to make an answer appear.

## How we work
- Test first: write the failing test, watch it fail, then make it pass. User-visible behaviour starts as a scenario in `apps/api/features/`.
- Do not special-case a test document. The product is for documents we have not seen.
- TypeScript strict, no `any`, no `@ts-ignore`. Validate input with zod at the edge.
- Small modules, plain SQL, no new dependency without a reason in the commit message.
- Comments explain why, not what.
- Keep `docs/AI_LOG.md` honest: record real AI mistakes and how they were caught, when they happen.
- Secrets live in `.env`, which is git-ignored.

## Commands
- `npm test` unit tests, `npm run bdd` behaviour tests, `npm run e2e` browser tests, `npm run eval` real-model evaluation
- `npm run typecheck`, `npm run lint`
- `docker compose up --build` runs everything
