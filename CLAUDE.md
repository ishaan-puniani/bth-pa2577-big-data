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

## Already done

- `CloneDetector.js`: `#filterCloneCandidates` (Map index of the compared file's chunks), `#expandCloneCandidates`, `#consolidateClones`; numeric `CHUNKSIZE`.
- `Clone.js`: a clone only expands when both source and target lines continue.
- `TimingStatistics.js` + `index.js`: `/timers` page (all / last 1000 / last 100, time per line, charts) and `/timers.json`; one formidable parser per upload.
- Generator `REPEAT` mode (A.java/B.java on repeat, unique names) and `stream-of-code-test.yaml`.
- `.devcontainer/`, `scripts/` (setup, install-corpus, run-test-stream, run-stream).
- Verified in Docker (2026-12-02, `REPEAT_COUNT=3`): A then B gives clones in B.java at lines 1-12 -> A:24, 4-10 -> A:15, 50-56 -> A:41, 60-73 -> A:60. 6 files gave 26 clones, ~31 µs/line.
- `CodeStreamConsumer.zip` (repo root, gitignored) built from `Containers/CodeStreamConsumer` without node_modules. Rebuild it if the code changes.

## Branches

- `original`: untouched course code. `minimal`: only the assignment tasks + Codespaces setup. `master` (this branch): same plus extra fixes (Clone.js target check, Map index, matchDetect restructure, upload fixes).

## Documents (Claude Docs)

- Written answers to the 3 submission questions: https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH (Q1 and Q3 updated with the measured run; Q3 has the measurement table and a time-per-line chart).
- Submission prep Q&A: **`assignment2/QnA.md`** in the repo is the primary version, tailored to this branch (common questions, branch differences table, this branch's implementation questions, timing, written questions, future improvements). The Claude Doc https://claude.ai/artifact/EQMQvJE2kZz5TDWbP88QHb is an earlier copy with both branches side by side (has a discussion checklist and the measured numbers too).
- When code or measured results change, update `assignment2/QnA.md` in the same commit (and the other branch's copy if a shared answer changes).
- If this session has the Claude Docs tools, edit the docs in place too. If not, give the user the updated text to paste, naming the section.

## Answering questions about the assignment

- First check the branch (`git branch --show-current`) and answer for that branch; say which branch an answer applies to when it differs.
- Ground answers in the code on disk, not in memory; quote `file:line` where useful. Examiners ask about: the CloneDetector implementation, clone accuracy, timing statistics and what they imply, future improvements.
- Key facts (master branch):
  - Pipeline in `index.js` `processFile`: preprocess (only `.java`; `isFileProcessed()` always returns false, see FIXME) -> transform (`#filterLines` blanks empty/comment lines, `#chunkify` makes overlapping chunks of CHUNKSIZE=5 content lines) -> `matchDetect` -> `CloneStorage.storeClones` -> `storeFile` (keeps contents + chunks in memory).
  - `#filterCloneCandidates` builds a `Map` (chunk lines joined -> chunks) of the compared file and confirms hits with `#chunkMatch()`; returns new candidates. `matchDetect` filters + expands per stored file, consolidates once at the end.
  - `Clone.isNext()` requires the same target file and continuing source AND target lines (`targetChunk` stored on the clone) -> B 4-10 -> A:15 (correct).
  - The Map index is rebuilt per stored file per new file: cost per file pair ~ c + m, but still linear growth per file and quadratic total. Next step = one global hash -> locations dictionary.
  - `#chunkMatch()` has no early exit. CHUNKSIZE=1 makes `isNext()` read `sourceChunk[-1]` and throw (caught by `.catch`, file fails). `CHUNKSIZE` is parsed with `parseInt`.
  - Only type 1 clones; no clones within the same file; clone is reported on the later file.
  - Upload: one formidable parser per request, parse errors logged, temp file deleted.
  - `/timers`: `total` timer = preprocess..storeFile, `match` = matchDetect + storeClones (hrtime ns -> µs). Time per line = total time / total lines (weighted). Windows: all / last 1000 / last 100. Charts downsampled to 500 buckets. Waiting time in the request queue is not measured (POST is answered before processing).
- Minimal differs: plain `filter().map().flat()`, original `matchDetect` loop and `Clone.js` (B 4-10 -> A:27), original upload handler. See the "Branch differences" table in the prep doc.
- Measured comparison (both runs ~20 000 corpus files, 2026-12-02): `minimal` was 5-9x FASTER than master (26.8 vs 151.7 ms per file at 20 000 files; slope 1.6 vs 7.2 ms per 1 000 files). Cause: course comment-regex bug (`closeMultiLineComment` tested before `trim()`, so an indented ` */` never closes a comment) leaves 88% of files with 0 chunks; minimal's loop is then free, while master rebuilds a `Map` of every stored file's chunks per new file (O(m)). Details: `assignment2/QnA.md` ("How does this differ between the branches?", "Why did 88% ... no chunks?") and `assignment2/submission-measurements.md` on `minimal`.

## Keep everything in sync

When the code or measured results change:
1. Re-test A/B: `DELAY=0 REPEAT_COUNT=1 bash scripts/run-test-stream.sh`, check `/` on port 8080.
2. Update `assignment2/QnA.md` first (see the Q&A rule above), then the README results table, this file, and, if the Claude Docs tools are available, the affected sections of both docs (prep doc: "Branch differences" table and the branch's Q&A section; written answers: Q1-Q3).
3. After the long run, replace "expected" wording with what was observed (file counts, times, heap, when it stalled) in `assignment2/QnA.md` and fill the Q3 measurement table in the written answers doc.
4. Rebuild `CodeStreamConsumer.zip` (without node_modules).

## Still to do

1. Corpus installed 2026-12-02 in `qc-volume` (163 589 Java files, 9.7 GB). Backup `Data/QualitasCorpus.zip` (3 410 242 395 bytes) kept, tars deleted.
2. Long run 19:38-20:09 (stopped by user at 21 461 files, 2 381 clones, heap 212 MB, no stall; final data in `measurements/timers-final.json`). Started (`stream-of-code.yaml`, detached). `scripts/sample-timers.py` (nohup) writes `measurements/samples.csv` every minute and `timers-<N>.json` (full per-file series) at milestones; timers-100/1000/5000 were saved late (at ~5 900 files), so take the milestone values from their series. Record `/timers` values (avg total, time per line, heap) at ~100 / 1 000 / 5 000 / 10 000 files and when it stalls or restarts.
3. Done at 20 000 files (2026-12-02): question 3 table + chart and the Q1/Q3 answers in the written-answers doc; numbers also in the Q&A doc https://claude.ai/artifact/EQMQvJE2kZz5TDWbP88QHb (checklist + "Measured" lines). `scripts/analyse-timers.py measurements/timers-N.json` recomputes them. If the run later stalls, add that to question 1.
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
- `all-at-once.yaml`: services `clone-detector` (bind-mounts `Containers/cljdetector`, `CHUNKSIZE` default 20, `SOURCEDIR` default `/QualitasCorpus`, `TZ` default `Europe/Stockholm`, all overridable from the shell), `dbstorage` (mongo, port 27017) and `monitor-tool` (port 8081, `./monitor-data` mounted at `/data`). Needs the `qc-volume` (external) even for the smoke test.
- `Containers/MonitorTool/src/monitor.js` (sampling, status updates, CSV, web page) and `src/stats.js` (linear vs exponential fit, trend classification).
- Query the db by hand: `docker compose -f all-at-once.yaml exec dbstorage mongosh cloneDetector` (e.g. `db.chunks.getIndexes()` to check the master-only indexes).

### Running in Codespaces
- Smoke test: `SOURCEDIR=/usr/src/app/test/data CHUNKSIZE=5 bash scripts/run-all-at-once.sh` (2 files; expect a few clones and status updates on port 8081). Then eclipse_SDK (`SOURCEDIR=/QualitasCorpus/QualitasCorpus-20130901r/Systems/eclipse_SDK`), then the full corpus (`bash scripts/run-all-at-once.sh`).
- The course author's full run took about 1 h (chunks) + 20 min (candidates) + 6 h 20 min (expand) on a laptop, without indexes. Codespaces stop after an idle timeout (default 30 min, configurable in GitHub settings up to 4 h), so check the timeout before a long run; `monitor-data/samples.csv` and `status.log` keep the data.
- The user does not want heavy load or Docker on their own machine: run and test only in the Codespace or another VM.

### Branch rules
- `assignment3-minimal` (based on `minimal`): implement only what task.md asks for. No extra optimisations (e.g. no added indexes, no algorithm changes); keep the diff against `minimal` small.
- `assignment3-master` (based on `master`): the same tasks; improvements beyond the task (indexes, parallelisation, better expansion, extra statistics) are allowed, but ask the user first and list them in the README.
- Same rules as above: work only in the Codespace, push only to `origin`, never to `mickesv/*`.

### Status (assignment3-master)
- Run 2026-12-02 in the Codespace without code changes: smoke test OK (4 correct clones, 10 status updates, chunkHash index present); eclipse_SDK (CHUNKSIZE 20) finished in 12 min 40 s: 22 634 files, 3 394 852 chunks, 39 689 candidates, 2 671 clones; chunks 9 min 6 s, candidates 2 min 52 s, expansion 18 s. Data in `measurements/assignment3/`; observations in `assignment3/QnA.md` ("Measured" lines). 10 s sampling is too coarse for expansion: use `SAMPLE_INTERVAL=2` for the full run.
- Implemented (originally written without Docker/Clojure):
  - Same as `assignment3-minimal`: `ts-println` -> `storage/addUpdate!` -> `statusUpdates` `{:timestamp :message :time}` (try/catch, `clear-db!` unchanged); MonitorTool (identical code); `all-at-once.yaml` with `monitor-tool`.
  - Master-only: `storage/index-chunks!` (`ensure-index` on `chunks.chunkHash`, before candidates) and `storage/index-candidates!` (`instances.fileName`, after the `$out` replaces `candidates`), each announced with `ts-println` so MonitorTool shows their duration; `TZ` env for the detector.
  - MonitorTool derived statistics (for the report questions): chunks per file, average clone size (lines of first instance) and instances per clone (aggregation on `clones` every `CLONE_STATS_EVERY`=6 samples), candidates consumed per clone, expansion progress and ETA.
- To do: 1) ~~smoke test~~ done; 2) ~~eclipse_SDK run~~ done; 3) full corpus run (`SAMPLE_INTERVAL=2 bash scripts/run-all-at-once.sh`) with MonitorTool, save `monitor-data/`; 4) optionally compare with an `assignment3-minimal` run on the same data (effect of the indexes); 5) write the statistics report (submission question 2 + raw data sample) from the measured data and replace "expected" answers in `assignment3/QnA.md` with observations. Keep the README tables, QnA.md and this section in sync.

### Submission and Q&A (assignment 3)
- Submission questions are in `Documentation/Big-Data-Analytics.org` ("Assignment Submission: All at Once Clone Detector", ~line 1393): 1) can the full corpus be processed / why it fails / remedies; 2) report with collected statistics and discussion: time per chunk, per candidate, per expansion vs. units processed (explain with the algorithm), average clone size and chunks per file for progress prediction; 4) sample of raw statistics (~first 100 lines of `samples.csv`). The meeting covers: cljDetector modifications, MonitorTool, statistics, future improvements.
- `assignment3/QnA.md` (this branch's version) has model answers to all of these plus likely meeting questions. Answers about results are reasoned from the code; update them with observed numbers after the runs. When code changes, update the matching Q&A answers in the same commit.
- Known limits: per-interval ms/unit includes idle time of other steps (only the collection that changes in that step is meaningful); the first sample after a `$out` shows all candidates at once; `estimatedDocumentCount` can lag slightly behind during bulk inserts.
