# How AI was used, and where it was wrong

## Setup

The project was built with Claude Code. One session (Claude Opus) read the brief, wrote the [spec](SPEC.md), the HTTP contract and the behaviour scenarios, then wrote the parts where a mistake is most expensive: the database schema, accounts, versioning, deletion and answer checking. Three Claude Sonnet agents worked in parallel on separate branches or folders: PDF and Word reading, the web app, and an evaluation set written by an agent that was told not to look at the code.

[`CLAUDE.md`](../CLAUDE.md) holds the standing rules. The main instructions behind the work were:

- "Write the failing test first, watch it fail, then make it pass."
- "Never guess a header mapping when alignment is ambiguous: fall back to the headerless form."
- "Do not special-case a test document. The product is for documents we have not seen."
- For the evaluator: "You are the independent examiner: do not read the app's source code, and do not tune anything to it."

## The one worth reading: tests passed, and the product failed

After the first full build, 143 unit tests and 41 behaviour scenarios passed, and a sample evaluation on our own fixtures was perfect. The AI's fixtures were clean, small tables that the AI had also written the parser for.

Then the independent evaluation ran on six government documents nobody had tuned for. The app answered **13 of 30** answerable questions. It invented nothing, but all eight table questions about a 487-page economic report came back "not found".

Measuring each stage separately showed that the right page had reached the model for all 25 questions with a known page. The causes were elsewhere:

1. Search returned the part of a long table that held its title, not the part that held the row. Now a hit on any part brings the whole table.
2. That PDF's font hides its decimal points, so `66.5` was read as `66�5`, and the number check correctly refused it.
3. When a header was too complex to map, later parts of the table carried no column names at all.

The lesson: tests written by the same mind as the code share its blind spots. The held-out set did what more unit tests could not.

## Other mistakes, and what caught them

| Mistake | Caught by | Fix |
|---|---|---|
| After one refused request, the model client switched to another JSON mode for good. Claude does not support that mode, so a single bad request would have broken every later question. | Calling the real API once before trusting the mock | `724125b` |
| Embedding ran on the server's main thread. One large upload froze the server for everyone, 680 ms at a time. | The evaluation's connection dropped during a 487-page upload | `97e5166` |
| Resolving a merge conflict with `npm install` on Linux removed the macOS, Windows and ARM binaries from the lockfile. Docker would have failed on an Apple Silicon laptop. | Starting the API on a Mac | "lockfile covers every platform again", with a test |
| The model added remarks such as "the table gives no unit". No quote can prove that, so correct answers were withheld in 2 of 10 runs. | Repeating one flaky question ten times | `3da0b6d` |
| Citations of a replaced document said "version 0". | Reading the web code against the API | `ad7f689` |
| A line made only of dots crashed table detection. | An arXiv paper | `c7c0eed` |
| `10^20` was read as `1020`. | The same paper, page 8 | `cc81721` |
