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
- Verified only outside Docker so far: A then B gives clones in B.java at lines 1-12 -> A:24, 4-10 -> A:15, 50-56 -> A:41, 60-73 -> A:60.
- Written answers to the three questions: Claude Doc https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH (reasoned from the code, not yet measured).

## Still to do

1. `bash scripts/run-test-stream.sh` and verify the A/B clones above on port 8080 (in Docker).
2. Install the corpus: user uploads the zip to `Data/`, then `bash scripts/install-corpus.sh Data/<file>.zip` (check `df -h` first).
3. Long run: `bash scripts/run-stream.sh`; record `/timers` values (avg total, time per line, heap) at ~100 / 1 000 / 5 000 / 10 000 files and when it stalls or restarts.
4. Fill the measurement table under question 3 in the doc and update the answers with what was actually observed.
5. Submission also needs the CodeStreamConsumer folder zipped (question 4 in Documentation/Big-Data-Analytics.org).
