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

4. My own checks threw away correct answers whose quote skipped the middle cells of a table row.

After these fixes the same set gave 23 to 24 of 30. Because it had been studied, that number proves little, so a second set was written and run once: 18 of 23 correct, none wrong, all 7 unanswerable questions refused.

The lesson: tests written by the same mind as the code share its blind spots. The held-out set did what more unit tests could not.

## The one that broke the main promise

The support check was meant to see "the full lines around the quote". The AI wrote exactly that, with a passing test. But a line in a PDF is where the text happened to wrap, not where the sentence ends:

> The Supplier shall under no circumstances
> be liable for any loss of customer data.

A claim that the Supplier *is* liable, quoting the second line, passed the code check, and the checker was never shown the "no". A separate AI reviewer found it. It had been given the code and the users' demands, and not told what we believed was safe. The checker now sees the whole passage and its neighbours. Eight true and false claims of this kind, three runs each against the real model, were all judged correctly (24 of 24).

## Other mistakes, and what caught them

| Mistake | Caught by | Fix |
|---|---|---|
| After one refused request, the model client switched to another JSON mode for good. Claude does not support that mode, so a single bad request would have broken every later question. | Calling the real API once before trusting the mock | `724125b` |
| Embedding ran on the server's main thread. One large upload froze the server for everyone, 680 ms at a time. | The evaluation's connection dropped during a 487-page upload | `97e5166` |
| Resolving a merge conflict with `npm install` on Linux removed the macOS, Windows and ARM binaries from the lockfile. Docker would have failed on an Apple Silicon laptop. | Starting the API on a Mac | "lockfile covers every platform again", with a test |
| A visitor could send a new made-up address with every request and never meet the sign-in limit. | The same reviewer: 55 of 55 attempts got through | `0551a8a` |
| A restart left a half-processed upload stuck for ten minutes. | The same reviewer | `b3c1ddf` |
| The scoring script marked "517.0" wrong because the key said "517". | Reading every answer marked wrong instead of trusting the total | `da8b70f` |
| The app said "the sources do not give this figure" after reading only an extract. | Reading the answers to unanswerable questions | `7b9f96d` |
| Reading a 615-page PDF took 39 seconds and a third of the time limit, on a fast server. | Uploading one to the Docker build and watching the clock | `8d7fe0c` |
| "The rent for 12 Mill Lane is 900 EUR" was withheld because the quote did not contain the 12. The AI's first fix, a better prompt and a second try, helped in 1 of 10 runs. | Using the finished app, after the evaluation had passed; then asking the same question ten times | `ff26b1d` |
| The model added remarks such as "the table gives no unit". No quote can prove that, so correct answers were withheld in 2 of 10 runs. | Repeating one flaky question ten times | `3da0b6d` |
| Citations of a replaced document said "version 0". | Reading the web code against the API | `ad7f689` |
| A line made only of dots crashed table detection. | An arXiv paper | `c7c0eed` |
| `10^20` was read as `1020`. | The same paper, page 8 | `cc81721` |
