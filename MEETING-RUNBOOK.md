# Meeting runbook: how to run the clone detectors

Commands for running both assignments live in the GitHub Codespace at the meeting. The submitted branches are `minimal` (assignment 2) and `assignment3-minimal` (assignment 3). Each demo takes 1–3 minutes.

## 1. Before the meeting

1. Start the Codespace (VS Code → Codespaces → open `bth-pa2577-big-data`). Wait until the terminal works.
2. Check Docker and the volumes:
   ```bash
   docker ps                                  # should be empty: nothing left running
   docker volume ls | grep -E 'qc-volume|dbstorage'
   # expect: qc-volume (corpus) and bth-pa2577-big-data_dbstorage (full-run database)
   ```
3. Commit or stash any local changes (`git status` should be clean) so you can switch branches.
4. Keep the **Ports** tab in view. Port 8080 is the assignment 2 consumer; port 8081 is the assignment 3 MonitorTool.
5. The Codespace stops after about 30 min without input (running containers do not count as activity). Click or type now and then while you talk.

## 2. Assignment 2 demo (CodeStreamConsumer, branch `minimal`)

```bash
git checkout minimal
DELAY=1 REPEAT_COUNT=3 bash scripts/run-test-stream.sh -d
```

- Open port **8080** `/`. It lists the files and the clones found. Expected clones in `B.java` (and in each repeated copy):

  | B.java lines | Reported at A.java | Note |
  |---|---|---|
  | 1–12 | 24 | |
  | 4–10 | 27 | Should be A:15. `Clone.isNext()` only checks source lines, so a match is extended with the wrong target. `master` fixes this. |
  | 50–56 | 41 | |
  | 60–73 | 60 | |

- Open **`/timers`**. It shows the timers (all / last 1000 / last 100), the time per line and the charts. Explain that `total` = preprocess to storeFile and `match` = matchDetect + storeClones, and that time in the request queue is not measured.
- Stop it:
  ```bash
  docker compose -f stream-of-code-test.yaml down
  ```

Optional: stream the real corpus for a few minutes to show the time per file growing:
```bash
bash scripts/run-stream.sh -d        # then watch /timers on 8080
docker compose -f stream-of-code.yaml down
```

Measured long run (20 859 files, 14.4 min): `assignment2/submission-measurements.md` on `minimal`.

## 3. Assignment 3 demo (cljDetector + MonitorTool, branch `assignment3-minimal`)

> **Do not use `scripts/run-all-at-once.sh` or plain `docker compose -f all-at-once.yaml up` here.** Both use the default project, and cljDetector starts with `clear`, which would empty the saved full-run database. Always add `-p demo`.

```bash
git checkout assignment3-minimal
docker compose -f stream-of-code-test.yaml down 2>/dev/null   # frees port 8080 from assignment 2
SOURCEDIR=/usr/src/app/test/data CHUNKSIZE=5 SAMPLE_INTERVAL=2 \
  docker compose -p demo -f all-at-once.yaml up --build -d
```

- Open port **8081** (MonitorTool). Within about 30 s it shows the counts of files, chunks, candidates and clones, the status updates from `ts-println`, and the per-interval statistics. Expected result: 2 files, 21 candidates, **4 clones**.
- Follow cljDetector's own output:
  ```bash
  docker compose -p demo -f all-at-once.yaml logs -f clone-detector
  ```
- Show the database (task 1: the `statusUpdates` collection):
  ```bash
  docker compose -p demo -f all-at-once.yaml exec dbstorage mongosh cloneDetector
  ```
  ```js
  db.statusUpdates.find().sort({_id: 1})
  db.clones.find().limit(2).pretty()
  db.getCollectionNames()
  ```
- Clean up (removes only the demo database):
  ```bash
  docker compose -p demo -f all-at-once.yaml down
  docker volume rm demo_dbstorage demo_dbconfig
  ```

Optional bigger demo (about 14 min, 39 689 candidates, 2 671 clones): the same `up` command with
`SOURCEDIR=/QualitasCorpus/QualitasCorpus-20130901r/Systems/eclipse_SDK` and no `CHUNKSIZE` (default 20).

## 4. Showing the full-corpus results

The full-run database is kept in `bth-pa2577-big-data_dbstorage`. Start only MongoDB (not cljDetector, which would clear it):

```bash
docker compose -f all-at-once.yaml up -d dbstorage
docker compose -f all-at-once.yaml exec dbstorage mongosh cloneDetector
```
```js
db.files.estimatedDocumentCount()    // 162 896
db.chunks.estimatedDocumentCount()   // 18 211 863
db.clones.countDocuments({})         // 24 963 (exact; the estimate shows 24 946)
db.statusUpdates.find().sort({_id: 1})
```
Stop it afterwards with `docker compose -f all-at-once.yaml stop dbstorage`.

Key numbers (CHUNKSIZE 20, about 4 h 42 min processing):

| Step | Time | Result |
|---|---|---|
| Store files | 2 min 14 s | 162 896 files |
| Store chunks | 58 min 47 s | 18 211 863 chunks (111.8 per file) |
| Identify candidates | 47 min 51 s | 586 086 candidates |
| Expand | 2 h 53 min | 24 963 clones; 53.2 lines, 2.91 instances, 23.5 candidates per clone |

- Expansion took about 18 ms per candidate and stayed flat. The time per clone fell from 5.8 s to 0.07 s.
- eclipse_SDK took 13 min 55 s on this branch (expansion 1 min 20 s) and 12 min 40 s on `assignment3-master` (expansion 18 s). Master's indexes make expansion 4.4x faster.

Files to open:
- `assignment3/submission.md`: the submitted answers and the raw-data sample.
- `measurements/assignment3-minimal/full-run/`: `part1-*` (files, chunks), `part2-*` (candidates, start of expansion), `part3-*` (resumed expansion; open `part3-monitor-page.html` in a browser for the charts), `final-db-stats.txt`.
- `measurements/assignment3-minimal/eclipse_SDK-chunk20/` and `smoke-test/`.

## 5. If something goes wrong

| Problem | Fix |
|---|---|
| `port is already allocated` (8080/8081) | Stop the other stack: `docker compose -f stream-of-code-test.yaml down`, `docker compose -p demo -f all-at-once.yaml down`, or `docker ps` and then `docker stop <name>`. |
| `external volume "qc-volume" not found` | Reinstall the corpus from the backup: `bash scripts/install-corpus.sh Data/QualitasCorpus.zip` (takes a while; do it before the meeting). |
| Codespace stopped mid-demo | Restart it. Volumes and files persist; rerun the command. |
| `version is obsolete` warning | Harmless. |
| Old status updates on 8081 | `clear` empties only files/chunks/candidates/clones, not `statusUpdates` (unchanged `clear-db!`, by design on minimal). Remove the `demo` volumes for a clean page. |
| Build is slow the first time | `lein deps` / `npm install` run once; later runs use the cache. |

## 6. Where the answers are

| Topic | File (branch) |
|---|---|
| Assignment 2 Q&A and "Be prepared to discuss" | `assignment2/QnA.md` (`minimal`; `master` has its own version) |
| Assignment 2 measurements | `assignment2/submission-measurements.md` (`minimal`), data in `measurements/minimal/` |
| Assignment 3 Q&A | `assignment3/QnA.md` (`assignment3-minimal`) |
| Assignment 3 submission | `assignment3/submission.md` (`assignment3-minimal`) |
| Submission zips (gitignored, repo root) | `CodeStreamConsumer.zip`, `assignment3-minimal-submission.zip` |
| Written answers (assignment 2) | https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH |
