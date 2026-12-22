# Chat with your documents

Upload PDFs, Word files or text, ask questions in plain language, and get answers where every statement links to the exact passage it came from. If the app cannot prove a statement from your documents, it does not show it.

## Run it

You need Docker, and an API key for any OpenAI-compatible model provider.

```bash
cp .env.example .env        # then set LLM_API_KEY and LLM_MODEL (and LLM_BASE_URL unless you use OpenAI)
docker compose up --build   # then open http://localhost:3000
```

The first build takes a few minutes, because it downloads a small embedding model into the image. Without a key the app still runs and shows the closest passages instead of written answers.

I tested with Claude: `LLM_BASE_URL=https://api.anthropic.com/v1`, `LLM_MODEL=claude-haiku-5-5`.

## How it works

```
Browser ── Next.js (pages, /api proxy) ── Express API ── Postgres + pgvector
                                            ├─ parser threads (PDF, DOCX, text)
                                            ├─ embedding thread (local model)
                                            └─ language model (any OpenAI-compatible API)
```

**Reading a file.** PDF text comes with positions, not structure. The parser rebuilds lines, columns and tables from those positions, and writes each table row with its column names: `Plan: Pro | Monthly: 49`. When it is unsure which header belongs to a column, it keeps the raw header lines instead of guessing. Each piece of text remembers where it sits on the page.

**Answering.**
1. Find passages by meaning (vectors) and by exact words (full text), and merge the two rankings. A hit on part of a table brings the whole table. Small libraries skip this and are sent whole.
2. The model replies with claims, each with quotes from the passages.
3. Code checks that every quote is really in the passage and that every number in the claim is in its quotes. A claim that fails is withheld. If any claim fails, the model gets one more try under the same checks.
4. A second model call sees only the claim, its quotes and the text around them, and rejects claims the evidence does not prove.
5. Before saving, a transaction checks that every cited document is still the current version.

The browser never receives text that failed a check. It is told how many statements were left out.

## What users said, and what I did about it

| They said | What the app does | Where |
|---|---|---|
| A wrong answer is worse than no answer; show me the source | Claims are verified in code, then by a second model call. Clicking a source opens the page with the passage highlighted. | [`answer/verify.ts`](apps/api/src/answer/verify.ts), [`grounding.feature`](apps/api/features/grounding.feature) |
| My documents are private | Row-level security in Postgres: the API's database role sees no rows until a user is set. A forgotten `WHERE` returns nothing, not someone else's data. | [`db/schema.sql`](apps/api/src/db/schema.sql), [`privacy.feature`](apps/api/features/privacy.feature) |
| No answers from the old version | The old version stops being searchable the moment a replacement is accepted, before the new one is even processed. A similar file name prompts "Is this a new version of…?". Older answers are marked. | [`documents/store.ts`](apps/api/src/documents/store.ts), [`versions.feature`](apps/api/features/versions.feature) |
| Long PDFs full of tables | Position-based table reading, headers carried across pages, whole tables sent to the model | [`ingest/pdf`](apps/api/src/ingest/pdf), [`tables.feature`](apps/api/features/tables.feature) |
| I don't know what's in documents others wrote | Two readings, both covered: document text is treated as untrusted (no tools, no links, plain-text display, text aimed at an AI is flagged), and "What's in this?" gives a cited overview | [`answer/prompts.ts`](apps/api/src/answer/prompts.ts), [`untrusted_documents.feature`](apps/api/features/untrusted_documents.feature) |
| Deleted means gone | One transaction removes the file, text and embeddings. A database trigger erases every answer that used the document. | [`db/schema.sql`](apps/api/src/db/schema.sql), [`deletion.feature`](apps/api/features/deletion.feature) |

## Decisions and trade-offs

- **Nothing appears until it is checked, so answers do not stream.** You wait a few seconds more. Streaming would show unverified text and then take it back, which is the wrong trade for people making decisions. This is the decision I would defend hardest.
- **Strict checking loses some correct answers.** A right answer with a sloppy quote is withheld. I chose that side of the error on purpose, and the evaluation counts the two kinds separately.
- **The model may not calculate.** "What is the total of these three?" returns the three figures. A computed number has no quote to check.
- **Files live in Postgres, not in object storage.** That makes "delete" one transaction with nothing left behind. It costs database size, and I would revisit it at larger scale.
- **No vector index.** One person's library is small enough to search exactly. Approximate indexes lose results when combined with a per-user filter.
- **Embeddings run locally.** One less company sees the documents, and setup needs one key instead of two. The model is English-first, so search is weaker in other languages.
- **An old version cannot be brought back by accident.** If a replacement cannot be read, the app says so and offers to restore the previous version. It never falls back silently.

## What I left out, and why

- **Scanned pages (OCR).** A misread digit becomes a confident wrong answer. The app says which pages it could not read. OCR should come with its own confidence checks.
- **Spreadsheets, slides and images.** Each needs its own reading and citation design.
- **Sharing and teams.** Every sharing feature is a new way to leak, and nobody asked for one.
- **Email verification and password reset.** Needed before a public launch, but they need a mail provider.
- **Version history.** Users asked for the old version to stop answering, so its text is purged.
- **More than one API process.** Rate limits are in memory. Uploads are processed one at a time, with people taking turns, so a very long document can hold up others for a minute or two.

## Biggest risks

1. **A true quote with a wrong reading.** The checks prove that the words are in the document, not that the document is right or that the reading is perfect. The second model call can make mistakes too. This is why the source is one click away.
2. **Table reading.** PDFs have no real tables, so unusual layouts can still lose a column name. The app then finds less, and says "not found" more often.
3. **"Not found" read as "not there".** On large libraries the model sees a selection. The wording says "I couldn't find", never "there is no".
4. **Documents that lie.** A stranger's document can state false things, and the app will quote them faithfully, with their source.
5. **The model provider sees passages** from the documents to write answers. The sign-up page says so. Deletion here does not reach the provider's own retention or database backups.
6. **Cost.** Each question makes two to four model calls. There are per-user limits, but no billing control.

## Tests

```bash
npm ci
docker run -d --name docchat-testdb -p 127.0.0.1:55440:5432 -e POSTGRES_PASSWORD=postgres pgvector/pgvector:pg17
npm test          # unit tests
npm run bdd       # behaviour: real API and Postgres, scripted model
npx playwright install chromium && npm run e2e
npm run eval -- apps/api/eval/sample --url http://localhost:3000   # real model, needs the app running with a key
```

The scenarios in [`apps/api/features`](apps/api/features) were written before the code. To check that they protect something, I switched off seven safeguards one at a time (row-level security, the erase trigger, the number check and so on); each time the matching scenario failed.

### Evaluation on documents the app had never seen

Two sets of real public documents (annual reports, budgets, a lease, contracts, benefits handbooks, a 615-page chip datasheet), with questions written by an agent that was told not to read the code. Model: `claude-haiku-5-5`.

| | Set 2, first run | Set 2, final code | Set 1, final code |
|---|---|---|---|
| Correct, of the answerable questions | **18 of 23** | 19 of 23 | 23 of 30 (first run: 13) |
| "Not found" although the answer was there | 5 | 4 | 4 |
| Incomplete or off-target answers | 0 | 0 | 3 |
| Answers stating a false fact | **0** | 0 | 0 |
| Questions without an answer, correctly refused | **7 of 7** | 7 of 7 | 9 of 10 |
| Right page cited, where the key names a page | 15 of 15 | 16 of 16 | 21 of 21 |

**Set 2, first run is the fair number**: the app had never seen those documents. Set 1 was studied and fixed against, so it only shows progress.

- After the first run of set 2 I changed two things: faster file reading, and a fix for numbers that a quote leaves out, found with a lease of my own. Nothing was changed because of a set 2 result, and both runs are published.
- The script counts one set 2 answer as wrong in each run. I corrected it by hand: it does not accept "80 tonnes" for the key "tonne".
- Two of the three incomplete answers on set 1 give the right figures but do not add or subtract them, by design. The third talks around the question.
- The app reads an extract, so it should never say that a document does not contain something. The check rejects most such statements, but one got through on set 1.
- Most misses are table questions. That is where I would work next.
- 53 answerable questions is a small sample, and answers vary a little between runs. Zero false facts here does not mean zero in general.
- Questions, document sources and every answer are in [`apps/api/eval/held-out`](apps/api/eval/held-out).

A 615-page PDF takes about a minute and a half to become searchable on an 8-core server, and longer on a laptop.

## AI setup

[`CLAUDE.md`](CLAUDE.md) holds the rules the AI worked under. [`docs/AI_LOG.md`](docs/AI_LOG.md) describes how it was used and where it was wrong. [`docs/SPEC.md`](docs/SPEC.md) is the specification it built from.
