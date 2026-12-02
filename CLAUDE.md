# CLAUDE.md

PA2577 Big Data Analytics assignment: Code Stream Clone Detector. Task: [assignment/task.md](assignment/task.md); background: [assignment/background.md](assignment/background.md); how to run: [README.md](README.md).

## Rules

- Work only in this GitHub Codespace. Run everything here (Docker-in-Docker), not on the user's local machine.
- Push only to `origin` (github.com/ishaan-puniani/bth-pa2577-big-data). Never push to, open PRs on, or add as a remote any `github.com/mickesv/*` repo (BigDataAnalytics, ProvisioningDeployment). The course repo was only the starting point; this repo is detached from it.
- Keep LF line endings in scripts (`.gitattributes` enforces it).

## Already done

- `CloneDetector.js`: `#filterCloneCandidates` (Map index of the compared file's chunks), `#expandCloneCandidates`, `#consolidateClones`; numeric `CHUNKSIZE`.
- `Clone.js`: a clone only expands when both source and target lines continue.
- `TimingStatistics.js` + `index.js`: `/timers` page (all / last 1000 / last 100, time per line, charts) and `/timers.json`; one formidable parser per upload.
- Generator `REPEAT` mode (A.java/B.java on repeat, unique names) and `stream-of-code-test.yaml`.
- `.devcontainer/`, `scripts/` (setup, install-corpus, run-test-stream, run-stream).
- Verified in Docker (2026-12-02, `REPEAT_COUNT=3`): A then B gives clones in B.java at lines 1-12 -> A:24, 4-10 -> A:15, 50-56 -> A:41, 60-73 -> A:60. 6 files gave 26 clones, ~31 µs/line.
- `CodeStreamConsumer.zip` (repo root, gitignored) built from `Containers/CodeStreamConsumer` without node_modules. Rebuild it if the code changes.
- Written answers to the three questions: Claude Doc https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH (reasoned from the code, not yet measured).

## Still to do

1. Corpus installed 2026-12-02 in `qc-volume` (163 589 Java files, 9.7 GB). Backup `Data/QualitasCorpus.zip` (3 410 242 395 bytes) kept, tars deleted.
2. Long run 19:38-20:09 (stopped by user at 21 461 files, 2 381 clones, heap 212 MB, no stall; final data in `measurements/timers-final.json`). Started (`stream-of-code.yaml`, detached). `scripts/sample-timers.py` (nohup) writes `measurements/samples.csv` every minute and `timers-<N>.json` (full per-file series) at milestones; timers-100/1000/5000 were saved late (at ~5 900 files), so take the milestone values from their series. Record `/timers` values (avg total, time per line, heap) at ~100 / 1 000 / 5 000 / 10 000 files and when it stalls or restarts.
3. Done at 20 000 files (2026-12-02): question 3 table + chart and the Q1/Q3 answers in the written-answers doc; numbers also in the Q&A doc https://claude.ai/artifact/EQMQvJE2kZz5TDWbP88QHb (checklist + "Measured" lines). `scripts/analyse-timers.py measurements/timers-N.json` recomputes them. If the run later stalls, add that to question 1.
4. Submit `CodeStreamConsumer.zip` with the doc (question 4 in Documentation/Big-Data-Analytics.org).
