# CLAUDE.md

PA2577 Big Data Analytics assignment: Code Stream Clone Detector. Task: [assignment2/task.md](assignment2/task.md); background: [assignment2/background.md](assignment2/background.md); how to run: [README.md](README.md).

## Rules

- Work only in this GitHub Codespace. Run everything here (Docker-in-Docker), not on the user's local machine.
- Push only to `origin` (github.com/ishaan-puniani/bth-pa2577-big-data). Never push to, open PRs on, or add as a remote any `github.com/mickesv/*` repo (BigDataAnalytics, ProvisioningDeployment). The course repo was only the starting point; this repo is detached from it.
- Keep LF line endings in scripts (`.gitattributes` enforces it).
- **Always keep the Q&A files up to date.** `assignment2/QnA.md` (assignment 2: CodeStreamConsumer/Generator) and, on the assignment3 branches, `assignment3/QnA.md` (assignment 3: cljDetector/MonitorTool) are the user's exam preparation for this branch. In the **same commit** as any change to code, configuration, scripts or measured results:
  - update every answer that the change affects (including the "Branch differences" table and file/line references);
  - add questions and answers for new features, fixes or design decisions (what was changed, why, and the trade-off);
  - replace "expected" answers with observed numbers once runs are done (counts, times, trends, when something stalled or failed);
  - add any question the user asks about the assignment that the file does not answer yet, with the answer given.
  - Before finishing a task, re-read the affected QnA.md sections and check that nothing contradicts the code on this branch. If an answer shared with the other branch changes, tell the user that the other branch's QnA.md needs the same update.

## Branches

- `original`: untouched course code. `minimal`: only the assignment tasks + Codespaces setup (this branch). `master`: same plus extra fixes (Clone.js target check, Map index, upload fixes).
- On `minimal`, keep changes to the provided code limited to the TODOs; don't add fixes beyond them without asking.

## Already done (minimal branch)

- `CloneDetector.js`: `#filterCloneCandidates` (plain `filter().map().flat()`), `#expandCloneCandidates`, `#consolidateClones`, as the TODO comments describe. `matchDetect()` and `Clone.js` are unchanged.
- `TimingStatistics.js` + `index.js`: `/timers` page (all / last 1000 / last 100, time per line, charts) and `/timers.json`. `fileReceiver` is unchanged.
- Generator `REPEAT` mode (A.java/B.java on repeat, unique names) and `stream-of-code-test.yaml`.
- `.devcontainer/`, `scripts/` (setup, install-corpus, run-test-stream, run-stream).
- Expected A/B result on this branch (logic check, not yet in Docker): clones in B.java at lines 1-12 -> A:24, 4-10 -> A:27, 50-56 -> A:41, 60-73 -> A:60. The 4-10 -> A:27 (instead of A:15) comes from the provided `Clone.isNext()` only checking source lines.
- On `master` (not this branch) the Docker test was verified 2026-12-02 (`REPEAT_COUNT=3`): 6 files gave 26 clones, ~31 µs/line.
- `CodeStreamConsumer.zip` (repo root, gitignored) built from `Containers/CodeStreamConsumer` without node_modules. Rebuild it if the code changes.
- Written answers to the three questions: Claude Doc https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH (its Q1/Q3 numbers are from master's run; replace them with this branch's numbers from `assignment2/submission-measurements.md`).
- Measured run of this branch (2026-12-02 20:52-21:07, `scripts/run-stream.sh -d` + `OUT_DIR=measurements/minimal python3 scripts/sample-timers.py`), stopped at 20 859 files after 14.4 min, no stall, no restart. Last 1 000 files: 0.6 ms/file (3.0 µs/line) at 1 000, 7.0 ms at 5 000, 10.1 ms at 10 000, 26.8 ms (134 µs/line) at 20 000; heap 421 MB at 20 000 (~22 KB/file -> ~3.5 GB for the corpus vs 4 144 MB V8 limit); 1 615 clones at 20 000; linear fit +1.6 ms per 1 000 files -> ~5.8 h for the remaining files; slowest file CssParser.java 3 780 lines 15.6 s. Consumer busy only 35% of the time (generator-bound). Results: `assignment2/submission-measurements.md`, data in `measurements/minimal/` (JSON files over 5 MB not committed).
- Finding: minimal was 5-9x faster than master's run (master 27 -> 792 µs/line, 152 ms/file at 20 000). Cause: 87.6% of files have 0 chunks on both branches, because the course regex `closeMultiLineComment` (`CloneDetector.js:5`) is tested on the untrimmed line, so an indented ` */` never closes a comment. With c = 0, minimal's c x m loop costs nothing, while master builds a `Map` of each stored file's chunks anyway. The regex is left unchanged (not a TODO).

## Documents (Claude Docs)

- Written answers to the 3 submission questions: https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH (reasoned from the code; Q2 mentions master's Map index and Q3 has an empty measurement table).
- Submission prep Q&A: **`assignment2/QnA.md`** in the repo is the primary version, tailored to this branch (common questions, branch differences table, this branch's implementation questions, timing, written questions, future improvements). The Claude Doc https://claude.ai/artifact/EQMQvJE2kZz5TDWbP88QHb is an earlier copy with both branches side by side.
- When code or measured results change, update `assignment2/QnA.md` in the same commit (and the other branch's copy if a shared answer changes).
- If this session has the Claude Docs tools, edit the docs in place too. If not, give the user the updated text to paste, naming the section.

## Answering questions about the assignment

- First check the branch (`git branch --show-current`) and answer for that branch; say which branch an answer applies to when it differs.
- Ground answers in the code on disk, not in memory; quote `file:line` where useful. Examiners ask about: the CloneDetector implementation, clone accuracy, timing statistics and what they imply, future improvements.
- Key facts (minimal branch):
  - Pipeline in `index.js` `processFile`: preprocess (only `.java`; `isFileProcessed()` always returns false, see FIXME) -> transform (`#filterLines` blanks empty/comment lines, `#chunkify` makes overlapping chunks of CHUNKSIZE=5 content lines) -> `matchDetect` -> `CloneStorage.storeClones` -> `storeFile` (keeps contents + chunks in memory).
  - `matchDetect` (unchanged) loops over all stored files and calls filter -> expand -> consolidate for each, on the cumulative `file.instances`.
  - `Clone.isNext()` only checks source lines -> B 4-10 reported at A:27 instead of A:15; a clone against file X can be extended with one against file Y.
  - `#chunkMatch()` has no early exit (always CHUNKSIZE comparisons). CHUNKSIZE=1 makes `isNext()` read `sourceChunk[-1]` and throw (caught by `.catch`, file fails). `CHUNKSIZE` from env is a string (bug only if set).
  - Only type 1 clones; no clones within the same file; clone is reported on the later file.
  - Cost per new file: sum over stored files of c x m x CHUNKSIZE line comparisons -> linear growth per file, quadratic total; expand/consolidate use `find` in `reduce` (quadratic in clones per file).
  - `/timers`: `total` timer = preprocess..storeFile, `match` = matchDetect + storeClones (hrtime ns -> µs). Time per line = total time / total lines (weighted). Windows: all / last 1000 / last 100. Charts downsampled to 500 buckets. Waiting time in the request queue is not measured (POST is answered before processing).
- Master differs: Map index per compared file, expand per compared file + consolidate once, `isNext()` also checks target file/lines (B 4-10 -> A:15), `parseInt(CHUNKSIZE)`, per-request formidable parser + temp file delete, generator quoting. See the "Branch differences" table in the prep doc.

## Keep everything in sync

When the code or measured results change:
1. Re-test A/B: `DELAY=0 REPEAT_COUNT=1 bash scripts/run-test-stream.sh`, check `/` on port 8080.
2. Update `assignment2/QnA.md` first (see the Q&A rule above), then the README results table, this file, and, if the Claude Docs tools are available, the affected sections of both docs (prep doc: "Branch differences" table and the branch's Q&A section; written answers: Q1-Q3).
3. After the long run, replace "expected" wording with what was observed (file counts, times, heap, when it stalled) in `assignment2/QnA.md` and fill the Q3 measurement table in the written answers doc.
4. Rebuild `CodeStreamConsumer.zip` (without node_modules).

## Still to do

1. ~~Install the corpus~~ done (163 589 Java files in `qc-volume`).
2. ~~Long run~~ done 2026-12-02 (see "Already done").
3. Fill the measurement table under question 3 in the written-answers doc with this branch's numbers (`assignment2/submission-measurements.md`) and use its filled-in sentences for Q1 and Q3.
4. Submit `CodeStreamConsumer.zip` with the doc (question 4 in Documentation/Big-Data-Analytics.org).
