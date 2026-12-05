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

## Assignment 3: Implementing Monitoring (cljDetector)

Read first: [assignment3/task.md](assignment3/task.md) and [assignment3/background.md](assignment3/background.md) (the hashing / all-at-once / MapReduce design and the "beer" expansion algorithm).

### Tasks (from task.md)
1. `cljdetector.core/ts-println` also stores the timestamp + message in the database through a new `storage/addUpdate!`, which writes to the new collection `statusUpdates`.
2. New container **MonitorTool** (any language) that watches the database and regularly reports the counts of `files chunks candidates clones` and any new `statusUpdates`.
3. Sample those counts regularly and compute processing-time statistics per interval, to answer: does the time to create a new unit (chunk, candidate, clone) increase or decrease with the number of already processed units, and is the change linear or exponential?
4. Visualise the statistics (terminal or a tiny web app; graphs help).
5. Add MonitorTool to `all-at-once.yaml` so it starts with cljDetector and attaches to the database.
6. Run `all-at-once.yaml` on the full Qualitas Corpus and collect statistics with MonitorTool.

### Where things are
- `Containers/cljdetector/src/cljdetector/core.clj`: `ts-println` (line ~11), `-main` with steps clear-db, read-files (store files, store chunks), detect-clones (identify candidates, expand), list-clones.
- `Containers/cljdetector/src/cljdetector/storage/storage.clj`: db `cloneDetector`, `collnames ["files" "chunks" "candidates" "clones"]`, `clear-db!` only clears those (decide whether `statusUpdates` should be cleared too), Monger (`mg`/`mc`) helpers, connection via `DBHOST`.
- `Containers/cljdetector/Dockerfile`: `FROM clojure`, `lein deps`, `ENTRYPOINT lein run`. Image tag `cljdetector`; built by `all-at-once.yaml` (`build:`) through `scripts/run-all-at-once.sh` (`up --build`).
- `all-at-once.yaml`: services `clone-detector` (bind-mounts `Containers/cljdetector`, `CHUNKSIZE` default 20, `SOURCEDIR` default `/QualitasCorpus`, both overridable from the shell), `dbstorage` (mongo, port 27017) and `monitor-tool` (port 8081, `./monitor-data` mounted at `/data`). Needs the `qc-volume` (external) even for the smoke test.
- `Containers/MonitorTool/src/monitor.js` (sampling, status updates, CSV, web page) and `src/stats.js` (linear vs exponential fit, trend classification).
- Query the db by hand: `docker compose -f all-at-once.yaml exec dbstorage mongosh cloneDetector`.

### Running in Codespaces
- Smoke test: `SOURCEDIR=/usr/src/app/test/data CHUNKSIZE=5 bash scripts/run-all-at-once.sh` (2 files; expect a few clones and status updates on port 8081). Then eclipse_SDK (`SOURCEDIR=/QualitasCorpus/QualitasCorpus-20130901r/Systems/eclipse_SDK`), then the full corpus (`bash scripts/run-all-at-once.sh`).
- The user does not want heavy load or Docker on their own machine: run and test only in the Codespace or another VM.
- The course author's full run took about 1 h (chunks) + 20 min (candidates) + 6 h 20 min (expand) on a laptop. Codespaces stop after an idle timeout (default 30 min, configurable in GitHub settings up to 4 h), so check the timeout before a long run and record MonitorTool output as it goes (e.g. to a file in the repo or a mounted volume).
- Background notice 3: indexes on `chunks.chunkHash` and `candidates.instances.fileName` speed things up significantly.

### Branch rules
- `assignment3-minimal` (based on `minimal`): implement only what task.md asks for. No extra optimisations (e.g. no added indexes, no algorithm changes); keep the diff against `minimal` small.
- `assignment3-master` (based on `master`): the same tasks; improvements beyond the task (indexes, parallelisation, better expansion, extra statistics) are allowed, but ask the user first and list them in the README.
- Same rules as above: work only in the Codespace, push only to `origin`, never to `mickesv/*`.

### Status (assignment3-minimal)
- Implemented, NOT yet run (written without Docker/Clojure; only bracket balance and MonitorTool syntax + the fit functions were checked):
  - `core.clj` `ts-println`: prints as before, then `storage/addUpdate!` with the timestamp string and the args joined by spaces, inside try/catch.
  - `storage.clj` `addUpdate!`: `mc/insert` into `statusUpdates` `{:timestamp <LocalDateTime string> :message <string> :time <java.util.Date>}` (new connection per call, same style as the other functions). `clear-db!` is unchanged, so `statusUpdates` from earlier runs remain.
  - MonitorTool (Node 18, express, mongodb 6): `estimatedDocumentCount` per collection every `SAMPLE_INTERVAL` s; `statusUpdates` polled by `_id`; per interval delta and ms/unit; series: files, chunks, candidates created, candidates consumed (expansion), clones; trend = relative change of linear fit over the x range (>10%), shape = exponential if R² (on y) beats linear by >0.05; web page on 8081; `monitor-data/samples.csv` + `status.log`.
  - `all-at-once.yaml`: `monitor-tool` service, `build:` for clone-detector, `SOURCEDIR`/`CHUNKSIZE`/`SAMPLE_INTERVAL` overridable.
  - MonitorTool derived statistics (for the report questions): chunks per file, average clone size (lines of first instance) and instances per clone (aggregation on `clones` every `CLONE_STATS_EVERY`=6 samples), candidates consumed per clone, expansion progress and ETA.
- Runs DONE (2-5 Dec 2026): smoke test OK. Full corpus, CHUNKSIZE 20, SAMPLE_INTERVAL 2, about 4 h 42 min processing: files 2 min 14 s (162 896), chunks 58 min 47 s (18 211 863), candidates 47 min 51 s (586 086, 2nd attempt after idle-timeout stop, resumed with `run ... clone-detector NoRead`), expansion 2 h 53 min (stopped by idle timeout at 61%, resumed 5 Dec with `docker compose -f all-at-once.yaml run -d --name a3-expand-resume --entrypoint lein clone-detector run -m clojure.main -e "(require 'cljdetector.core) (cljdetector.process.expander/expand-clones) ..."`): 24 963 clones (exact; estimated counts drifted to 24 946 / 473 candidates), 53.2 lines, 2.91 instances, 23.5 candidates per clone. Expansion: ~18 ms per candidate flat, per clone 5.8 s -> 0.07 s. eclipse_SDK on this branch: 13 min 55 s, expansion 1 min 20 s (master with indexes 18 s, 4.4x). Data: `measurements/assignment3-minimal/` (full-run part1/2/3, eclipse_SDK-chunk20, smoke-test). Final submission: `assignment3/submission.md`; zip `assignment3-minimal-submission.zip` (gitignored). The full-run MongoDB volume `bth-pa2577-big-data_dbstorage` still holds files/chunks/clones.
- Earlier to-do list (1-3 done, 4 drafted): 1) smoke test and fix anything that breaks; 2) eclipse_SDK run; 3) full corpus run with MonitorTool, save `monitor-data/`; 4) write the statistics report (submission question 2 + raw data sample) from the measured data and replace "expected" answers in `assignment3/QnA.md` with observations. Keep the README table, QnA.md and this section in sync.

### Submission and Q&A (assignment 3)
- Submission questions are in `Documentation/Big-Data-Analytics.org` ("Assignment Submission: All at Once Clone Detector", ~line 1393): 1) can the full corpus be processed / why it fails / remedies; 2) report with collected statistics and discussion: time per chunk, per candidate, per expansion vs. units processed (explain with the algorithm), average clone size and chunks per file for progress prediction; 4) sample of raw statistics (~first 100 lines of `samples.csv`). The meeting covers: cljDetector modifications, MonitorTool, statistics, future improvements.
- `assignment3/QnA.md` (this branch's version) has model answers to all of these plus likely meeting questions. Answers about results are reasoned from the code; update them with observed numbers after the runs. When code changes, update the matching Q&A answers in the same commit.
- Known limits: per-interval ms/unit includes idle time of other steps (only the collection that changes in that step is meaningful); the first sample after a `$out` shows all candidates at once; `estimatedDocumentCount` can lag slightly behind during bulk inserts.
