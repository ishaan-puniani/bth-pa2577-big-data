# CLAUDE.md

PA2577 Big Data Analytics assignment: Code Stream Clone Detector. Task: [assignment/task.md](assignment/task.md); background: [assignment/background.md](assignment/background.md); how to run: [README.md](README.md).

## Rules

- Work only in this GitHub Codespace. Run everything here (Docker-in-Docker), not on the user's local machine.
- Push only to `origin` (github.com/ishaan-puniani/bth-pa2577-big-data). Never push to, open PRs on, or add as a remote any `github.com/mickesv/*` repo (BigDataAnalytics, ProvisioningDeployment). The course repo was only the starting point; this repo is detached from it.
- Keep LF line endings in scripts (`.gitattributes` enforces it).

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
- Written answers to the three questions: Claude Doc https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH (reasoned from the code, not yet measured).

## Still to do

1. Install the corpus: user uploads the zip to `Data/`, then `bash scripts/install-corpus.sh Data/<file>.zip` (check `df -h` first).
2. Long run: `bash scripts/run-stream.sh`; record `/timers` values (avg total, time per line, heap) at ~100 / 1 000 / 5 000 / 10 000 files and when it stalls or restarts.
3. Fill the measurement table under question 3 in the doc and update the answers with what was actually observed.
4. Submit `CodeStreamConsumer.zip` with the doc (question 4 in Documentation/Big-Data-Analytics.org).
