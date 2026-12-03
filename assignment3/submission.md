# Assignment 3 submission: All-at-Once Clone Detector with MonitorTool

Branch `assignment3-minimal`: only what the task asks for, with no extra indexes or algorithm changes. Runs on the full Qualitas Corpus (163 589 Java files in the volume, CHUNKSIZE 20) in a GitHub Codespace (4 cores, 16 GB RAM), 2–3 December 2026. MonitorTool sampled the database every 2 s.

> **Draft, written while expansion is still running.** Expansion numbers are from its first 40 minutes (23% of the candidates consumed). If the run finishes, the expansion, clone-size and total-time figures will be replaced with final values.

## Summary of the run

| Step | Started (UTC) | Duration | Result | Time per unit |
| --- | --- | --- | --- | --- |
| Storing files | 2 Dec 21:14:54 | 2 min 14 s | 162 896 files | 0.82 ms per file |
| Storing chunks | 2 Dec 21:17:08 | 58 min 47 s | 18 211 863 chunks (111.8 per file) | 0.19 ms per chunk on average |
| Identifying candidates (2nd attempt) | 3 Dec 09:11:09 | 47 min 51 s | 586 086 candidates | 4.9 ms per candidate (0.16 ms per chunk grouped) |
| Expanding candidates | 3 Dec 09:59:00 | running; about 2.7 h projected (ends about 12:40) | after 40 min: 580 clones, 135 312 candidates consumed | 14–19 ms per candidate consumed, falling |

The first attempt at identifying candidates was cut off when the Codespace stopped on its idle timeout (2 Dec, about 22:32). Files and chunks were already stored in MongoDB, so the run was resumed the next morning with `lein run NoRead`, which skips clearing and reading and starts at candidate identification. The candidate count is the same as in the course author's run (586 086), which confirms that chunking and grouping behave as expected.

Raw data: `measurements/assignment3-minimal/full-run/` (`part1-samples.csv` = files and chunks, `part2-samples-snapshot.csv` = candidates and expansion, `*-status.log` = the `statusUpdates`, `*-stats.json` = MonitorTool's trend fits). Smaller runs: `measurements/assignment3-minimal/smoke-test/` (2 test files) and, on the `assignment3-master` branch, eclipse_SDK.

## 1. Are you able to process the entire Qualitas Corpus?

**Reading, chunking and candidate identification: yes, fully. Expansion: running; at the measured rate it needs about 2.7 h in total**, so a full run takes about 4.5 h of processing (2 min files, 59 min chunks, 48 min candidates, about 2.7 h expansion). It did not finish in one go: the Codespace's idle timeout stopped the first attempt during candidate identification.

The main issues:

- **Expansion is sequential and query-bound.** `expand-clones` takes one candidate at a time and runs several aggregations per candidate (find overlapping candidates, remove them, repeat until nothing overlaps) from a single Clojure thread. MongoDB does the work while the detector waits, so only about one core is busy.
- **No indexes.** The overlap query filters on `instances.fileName`, and without an index every query scans all remaining candidates. Measured: 14–19 ms per consumed candidate.
- **Candidate identification does not fit in memory.** One `$group` over 18.2 million chunks, with `$push` of every instance, used up to about 7.7 GB of RAM in MongoDB and spilled temporary data to disk. On the Codespace's disk it took 48 minutes, more than twice the course author's 20.
- **Everything is one long, stateful run.** All steps run in one process, and progress is lost if it stops. The idle timeout of the environment, not the algorithm, was what stopped our first attempt.
- Smaller issues: every storage call opens a new MongoDB connection that is never closed, and long lazy cursors can time out (the course's "elegant" expansion failed this way).

How to avoid them:

1. Indexes on `chunks.chunkHash` and `candidates.instances.fileName`. On the `assignment3-master` branch, which adds them, eclipse_SDK expanded 39 689 candidates in 18 s, about 0.45 ms per candidate. That is not a like-for-like comparison (eclipse_SDK has about 15 times fewer candidates to scan), so comparing both branches on the same data is still to do.
2. Parallel expansion: split candidates by file or hash range, expand in several workers, and merge overlapping clones in a final step.
3. Make the steps resumable (the `NoRead` flag already helped) and run long jobs on a VM, or keep the Codespace active.
4. Reuse one database connection, and avoid holding long-lived cursors.

## 2. Collected statistics and analysis

MonitorTool counts `files`, `chunks`, `candidates` and `clones` every 2 s and computes, per interval, the time per new unit (interval length / units added, or removed for candidates during expansion). It fits linear and exponential models of time per unit against units processed and reports the trend. Only the collection that changes in the current step gives a meaningful time per unit.

### 2a. Is the time to generate chunks constant?

**Roughly constant: it varies with file size, not with the number of chunks already stored.**

| Chunks already stored | Time per chunk | Chunks per second |
| --- | --- | --- |
| 0–2 M | 0.15 ms | 6 518 |
| 2–4 M | 0.29 ms | 3 452 |
| 4–6 M | 0.15 ms | 6 893 |
| 6–8 M | 0.22 ms | 4 459 |
| 8–10 M | 0.26 ms | 3 927 |
| 10–12 M | 0.17 ms | 5 759 |
| 12–14 M | 0.23 ms | 4 409 |
| 14–16 M | 0.15 ms | 6 727 |
| 16–18 M | 0.13 ms | 7 512 |

There is no upward trend: the last 2 million chunks were the fastest. This is expected from the algorithm. Each file is chunked on its own (a map over files), and chunks are inserted in batches without any secondary index, so earlier chunks do not make new ones more expensive (only the `_id` B-tree grows, at O(log n) per insert). The variation comes from the files: `chunkify-file` calls `nthrest` from the start of the file for every chunk, so long files cost more per chunk. The slow stretches matched systems with large files; for example, around 3.4 M chunks the detector was in `jtopen` at 100% CPU while MongoDB was idle.

### 2b. Is the time to generate clone candidates constant?

**The question does not apply in the usual sense: all 586 086 candidates appear at once.** Candidate identification is a single aggregation (`$group` by `chunkHash`, `$match` on more than one instance, `$out` to `candidates`). MonitorTool saw 0 candidates for the whole 47 min 51 s, then 586 086 in one sample. The only meaningful figure is the average: 4.9 ms per candidate, or 0.16 ms per chunk grouped.

The cost depends on the number of chunks to group (18.2 M), not on the number of candidates found so far. In this environment the step was limited by memory and disk: MongoDB grew to about 7.7 GB of RAM and wrote temporary data to disk, and free disk space dropped by about 2 GB during the step. The course author's run on a laptop took about 20 minutes.

### 2c. Is the time to expand candidates constant?

**It decreases slowly as candidates are consumed. It depends on the remaining candidates, not on the clones already found.**

| Time (UTC) | Candidates remaining | Time per consumed candidate | Consumed per second | Time per new clone |
| --- | --- | --- | --- | --- |
| 09:59 | 585 933 | 19.0 ms | 52.6 | 4.8 s |
| 10:04 | 570 127 | 18.9 ms | 52.8 | 6.0 s |
| 10:09 | 554 250 | 19.0 ms | 52.6 | 5.8 s |
| 10:14 | 538 445 | 16.5 ms | 60.7 | 4.8 s |
| 10:19 | 520 200 | 18.2 ms | 55.0 | 4.2 s |
| 10:24 | 503 680 | 17.3 ms | 57.9 | 3.8 s |
| 10:29 | 486 286 | 17.8 ms | 56.3 | 2.9 s |
| 10:34 | 469 355 | 16.8 ms | 59.4 | 3.1 s |

(5-minute windows of the 2-s samples.) MonitorTool's fit over all samples classifies the time per consumed candidate as decreasing (−36% over the observed range) with a linear rather than exponential shape, although the per-sample noise is large (R² 0.005).

This matches the algorithm. Each step of the "beer" expansion runs an aggregation that matches candidates on `instances.fileName`. Without an index that is a collection scan, so its cost is proportional to the number of candidates still in the collection, and it shrinks as candidates are removed. Clones are only inserted, never queried, so the number of clones already stored has no effect. The time per new clone falls faster than the time per candidate (4.8 s to about 3 s) because the first clones were very large: whole files duplicated between versions of the same system, each consuming hundreds of candidates.

### 2d. What is the average clone size, and how can it predict progress?

After 40 minutes: **580 clones, average size 301 lines (first instance), 2.32 instances per clone, 233 candidates consumed per clone.** These early clones are much larger than the final average will be: the course author's run ended with about 25 000 clones from the same 586 086 candidates, about 23 candidates per clone.

Use: each clone of L lines covers about L − CHUNKSIZE + 1 chunk positions, and each position is a candidate, so the average clone size gives the candidates consumed per clone. Then remaining clones ≈ remaining candidates / candidates per clone, and time left ≈ remaining candidates / consumption rate. MonitorTool shows this as "Estimated time left for expansion": about 2.0 h at 10:39 (450 774 candidates left, 64 per second). Because clone size falls during the run, an estimate in clones is unreliable early on; an estimate in candidates is more stable.

### 2e. What is the average number of chunks per file, and how can it predict progress?

**111.8 chunks per file** (18 211 863 chunks / 162 896 files) at CHUNKSIZE 20. eclipse_SDK alone gives 150 per file, so the corpus average is lower than that of one large system.

Use: all files are stored before chunking starts, so the file count is known early. Expected chunks ≈ files × chunks per file (from an earlier run or a sample), chunk progress = chunks stored / expected chunks, and time left = remaining chunks / current chunk rate. Candidate identification is one aggregation over all chunks, so its duration can be predicted from the chunk count and an earlier run's grouping rate (here about 6 300 chunks per second).

### Why these results: implementation, tools and database

- **The database does most of the work.** Chunk storage is limited by the Clojure side (chunking, about one core). Candidate identification and expansion are limited by MongoDB, with the detector waiting.
- **Indexes decide the expansion speed.** Without an index every overlap query scans all remaining candidates. With the two indexes (`assignment3-master`), eclipse_SDK needed about 0.45 ms per candidate against 14–19 ms here; part of that gap is eclipse_SDK's smaller candidate collection.
- **`$out` makes candidate creation invisible to a counter.** Monitoring by counting documents only works for steps that write incrementally.
- **The environment matters.** The Codespace's disk made the spilling `$group` more than twice as slow as on the author's laptop, and its idle timeout ended the first attempt.

## 3. Code

`assignment3-minimal-submission.zip` contains `Containers/cljdetector`, `Containers/MonitorTool` and `all-at-once.yaml`.

Changes to cljDetector (everything else is unchanged):

- `core.clj`, `ts-println`: still prints as before, then stores the same timestamp and the message through `storage/addUpdate!`. The write is wrapped in try/catch so a failing status update never stops the detection.
- `storage.clj`, new `addUpdate!`: inserts `{timestamp, message, time}` into the new collection `statusUpdates`.

`all-at-once.yaml`: new `monitor-tool` service attached to `dbstorage` (web page on port 8081, data in `./monitor-data`); `build:` for the detector; `SOURCEDIR`, `CHUNKSIZE` and `SAMPLE_INTERVAL` can be set from the shell.

MonitorTool (Node.js): counts the four collections with `estimatedDocumentCount` every `SAMPLE_INTERVAL` seconds, reads new `statusUpdates`, computes time per unit, fits linear and exponential trends, derives chunks per file, clone size and expansion progress, and serves a web page with tables and charts. It appends every sample to `samples.csv` and every status update to `status.log`.

## 4. Raw data sample

First 100 samples of `part1-samples.csv` (2-s interval). The first two rows still show the smoke test's counts before the database was cleared. Columns: counts per collection, change since the previous sample, and ms per new unit.

```csv
time,phase,files,chunks,candidates,clones,delta_files,delta_chunks,delta_candidates,delta_clones,ms_per_files,ms_per_chunks,ms_per_candidates,ms_per_clones
2026-12-02T21:14:52.229Z,(no status updates yet),2,143,0,4,,,,,,,,
2026-12-02T21:14:54.241Z,(no status updates yet),2,143,0,4,0,0,0,0,,,,
2026-12-02T21:14:56.248Z,Storing files...,3300,0,0,0,3298,-143,0,-4,0.6086,14.0350,,501.7500
2026-12-02T21:14:58.253Z,Storing files...,5800,0,0,0,2500,0,0,0,0.8020,,,
2026-12-02T21:15:00.261Z,Storing files...,7100,0,0,0,1300,0,0,0,1.5446,,,
2026-12-02T21:15:02.267Z,Storing files...,9700,0,0,0,2600,0,0,0,0.7715,,,
2026-12-02T21:15:04.271Z,Storing files...,11200,0,0,0,1500,0,0,0,1.3360,,,
2026-12-02T21:15:06.275Z,Storing files...,13200,0,0,0,2000,0,0,0,1.0020,,,
2026-12-02T21:15:08.282Z,Storing files...,14600,0,0,0,1400,0,0,0,1.4336,,,
2026-12-02T21:15:10.286Z,Storing files...,16800,0,0,0,2200,0,0,0,0.9109,,,
2026-12-02T21:15:12.291Z,Storing files...,18800,0,0,0,2000,0,0,0,1.0025,,,
2026-12-02T21:15:14.295Z,Storing files...,20700,0,0,0,1900,0,0,0,1.0547,,,
2026-12-02T21:15:16.299Z,Storing files...,22100,0,0,0,1400,0,0,0,1.4314,,,
2026-12-02T21:15:18.304Z,Storing files...,25100,0,0,0,3000,0,0,0,0.6683,,,
2026-12-02T21:15:20.307Z,Storing files...,27500,0,0,0,2400,0,0,0,0.8346,,,
2026-12-02T21:15:22.310Z,Storing files...,29600,0,0,0,2100,0,0,0,0.9538,,,
2026-12-02T21:15:24.315Z,Storing files...,31300,0,0,0,1700,0,0,0,1.1794,,,
2026-12-02T21:15:26.320Z,Storing files...,32800,0,0,0,1500,0,0,0,1.3367,,,
2026-12-02T21:15:28.325Z,Storing files...,33900,0,0,0,1100,0,0,0,1.8227,,,
2026-12-02T21:15:30.331Z,Storing files...,36700,0,0,0,2800,0,0,0,0.7164,,,
2026-12-02T21:15:32.335Z,Storing files...,39600,0,0,0,2900,0,0,0,0.6910,,,
2026-12-02T21:15:34.339Z,Storing files...,43400,0,0,0,3800,0,0,0,0.5274,,,
2026-12-02T21:15:36.343Z,Storing files...,46200,0,0,0,2800,0,0,0,0.7157,,,
2026-12-02T21:15:38.346Z,Storing files...,49000,0,0,0,2800,0,0,0,0.7154,,,
2026-12-02T21:15:40.350Z,Storing files...,51700,0,0,0,2700,0,0,0,0.7422,,,
2026-12-02T21:15:42.366Z,Storing files...,54000,0,0,0,2300,0,0,0,0.8765,,,
2026-12-02T21:15:44.372Z,Storing files...,56000,0,0,0,2000,0,0,0,1.0030,,,
2026-12-02T21:15:46.376Z,Storing files...,59700,0,0,0,3700,0,0,0,0.5416,,,
2026-12-02T21:15:48.381Z,Storing files...,62000,0,0,0,2300,0,0,0,0.8717,,,
2026-12-02T21:15:50.385Z,Storing files...,64500,0,0,0,2500,0,0,0,0.8016,,,
2026-12-02T21:15:52.393Z,Storing files...,66900,0,0,0,2400,0,0,0,0.8367,,,
2026-12-02T21:15:54.397Z,Storing files...,70400,0,0,0,3500,0,0,0,0.5726,,,
2026-12-02T21:15:56.402Z,Storing files...,73100,0,0,0,2700,0,0,0,0.7426,,,
2026-12-02T21:15:58.406Z,Storing files...,75500,0,0,0,2400,0,0,0,0.8350,,,
2026-12-02T21:16:00.409Z,Storing files...,78500,0,0,0,3000,0,0,0,0.6677,,,
2026-12-02T21:16:02.413Z,Storing files...,81100,0,0,0,2600,0,0,0,0.7708,,,
2026-12-02T21:16:04.417Z,Storing files...,85100,0,0,0,4000,0,0,0,0.5010,,,
2026-12-02T21:16:06.421Z,Storing files...,86900,0,0,0,1800,0,0,0,1.1133,,,
2026-12-02T21:16:08.426Z,Storing files...,88800,0,0,0,1900,0,0,0,1.0553,,,
2026-12-02T21:16:10.431Z,Storing files...,90700,0,0,0,1900,0,0,0,1.0553,,,
2026-12-02T21:16:12.435Z,Storing files...,94300,0,0,0,3600,0,0,0,0.5567,,,
2026-12-02T21:16:14.438Z,Storing files...,97000,0,0,0,2700,0,0,0,0.7419,,,
2026-12-02T21:16:16.442Z,Storing files...,99400,0,0,0,2400,0,0,0,0.8350,,,
2026-12-02T21:16:18.445Z,Storing files...,102400,0,0,0,3000,0,0,0,0.6677,,,
2026-12-02T21:16:20.449Z,Storing files...,105900,0,0,0,3500,0,0,0,0.5726,,,
2026-12-02T21:16:22.454Z,Storing files...,109500,0,0,0,3600,0,0,0,0.5569,,,
2026-12-02T21:16:24.458Z,Storing files...,112100,0,0,0,2600,0,0,0,0.7708,,,
2026-12-02T21:16:26.461Z,Storing files...,116200,0,0,0,4100,0,0,0,0.4885,,,
2026-12-02T21:16:28.464Z,Storing files...,121000,0,0,0,4800,0,0,0,0.4173,,,
2026-12-02T21:16:30.469Z,Storing files...,123700,0,0,0,2700,0,0,0,0.7426,,,
2026-12-02T21:16:32.474Z,Storing files...,126200,0,0,0,2500,0,0,0,0.8020,,,
2026-12-02T21:16:34.477Z,Storing files...,127500,0,0,0,1300,0,0,0,1.5408,,,
2026-12-02T21:16:36.480Z,Storing files...,129700,0,0,0,2200,0,0,0,0.9105,,,
2026-12-02T21:16:38.485Z,Storing files...,130700,0,0,0,1000,0,0,0,2.0050,,,
2026-12-02T21:16:40.489Z,Storing files...,131300,0,0,0,600,0,0,0,3.3400,,,
2026-12-02T21:16:42.493Z,Storing files...,132300,0,0,0,1000,0,0,0,2.0040,,,
2026-12-02T21:16:44.498Z,Storing files...,133800,0,0,0,1500,0,0,0,1.3367,,,
2026-12-02T21:16:46.505Z,Storing files...,134900,0,0,0,1100,0,0,0,1.8245,,,
2026-12-02T21:16:48.509Z,Storing files...,136400,0,0,0,1500,0,0,0,1.3360,,,
2026-12-02T21:16:50.513Z,Storing files...,139000,0,0,0,2600,0,0,0,0.7708,,,
2026-12-02T21:16:52.518Z,Storing files...,140900,0,0,0,1900,0,0,0,1.0553,,,
2026-12-02T21:16:54.522Z,Storing files...,143420,0,0,0,2520,0,0,0,0.7952,,,
2026-12-02T21:16:56.527Z,Storing files...,145700,0,0,0,2280,0,0,0,0.8794,,,
2026-12-02T21:16:58.531Z,Storing files...,147900,0,0,0,2200,0,0,0,0.9109,,,
2026-12-02T21:17:00.534Z,Storing files...,150800,0,0,0,2900,0,0,0,0.6907,,,
2026-12-02T21:17:02.539Z,Storing files...,153800,0,0,0,3000,0,0,0,0.6683,,,
2026-12-02T21:17:04.542Z,Storing files...,156800,0,0,0,3000,0,0,0,0.6677,,,
2026-12-02T21:17:06.547Z,Storing files...,159900,0,0,0,3100,0,0,0,0.6468,,,
2026-12-02T21:17:08.551Z,Storing files...,162600,0,0,0,2700,0,0,0,0.7422,,,
2026-12-02T21:17:10.557Z,Storing chunks of size 20 ...,162896,0,0,0,296,0,0,0,6.7770,,,
2026-12-02T21:17:12.560Z,Storing chunks of size 20 ...,162896,14600,0,0,0,14600,0,0,,0.1372,,
2026-12-02T21:17:14.564Z,Storing chunks of size 20 ...,162896,29400,0,0,0,14800,0,0,,0.1354,,
2026-12-02T21:17:16.569Z,Storing chunks of size 20 ...,162896,52900,0,0,0,23500,0,0,,0.0853,,
2026-12-02T21:17:18.574Z,Storing chunks of size 20 ...,162896,75300,0,0,0,22400,0,0,,0.0895,,
2026-12-02T21:17:20.578Z,Storing chunks of size 20 ...,162896,97900,0,0,0,22600,0,0,,0.0887,,
2026-12-02T21:17:22.582Z,Storing chunks of size 20 ...,162896,121400,0,0,0,23500,0,0,,0.0853,,
2026-12-02T21:17:24.585Z,Storing chunks of size 20 ...,162896,140100,0,0,0,18700,0,0,,0.1071,,
2026-12-02T21:17:26.591Z,Storing chunks of size 20 ...,162896,155700,0,0,0,15600,0,0,,0.1286,,
2026-12-02T21:17:28.595Z,Storing chunks of size 20 ...,162896,173300,0,0,0,17600,0,0,,0.1139,,
2026-12-02T21:17:30.600Z,Storing chunks of size 20 ...,162896,197300,0,0,0,24000,0,0,,0.0835,,
2026-12-02T21:17:32.603Z,Storing chunks of size 20 ...,162896,218000,0,0,0,20700,0,0,,0.0968,,
2026-12-02T21:17:34.615Z,Storing chunks of size 20 ...,162896,238200,0,0,0,20200,0,0,,0.0996,,
2026-12-02T21:17:36.619Z,Storing chunks of size 20 ...,162896,255000,0,0,0,16800,0,0,,0.1193,,
2026-12-02T21:17:38.622Z,Storing chunks of size 20 ...,162896,267300,0,0,0,12300,0,0,,0.1628,,
2026-12-02T21:17:40.626Z,Storing chunks of size 20 ...,162896,281400,0,0,0,14100,0,0,,0.1421,,
2026-12-02T21:17:42.630Z,Storing chunks of size 20 ...,162896,300100,0,0,0,18700,0,0,,0.1072,,
2026-12-02T21:17:44.633Z,Storing chunks of size 20 ...,162896,318900,0,0,0,18800,0,0,,0.1065,,
2026-12-02T21:17:46.637Z,Storing chunks of size 20 ...,162896,337700,0,0,0,18800,0,0,,0.1066,,
2026-12-02T21:17:48.640Z,Storing chunks of size 20 ...,162896,357300,0,0,0,19600,0,0,,0.1022,,
2026-12-02T21:17:50.644Z,Storing chunks of size 20 ...,162896,371500,0,0,0,14200,0,0,,0.1411,,
2026-12-02T21:17:52.649Z,Storing chunks of size 20 ...,162896,391800,0,0,0,20300,0,0,,0.0988,,
2026-12-02T21:17:54.654Z,Storing chunks of size 20 ...,162896,410800,0,0,0,19000,0,0,,0.1055,,
2026-12-02T21:17:56.659Z,Storing chunks of size 20 ...,162896,429200,0,0,0,18400,0,0,,0.1090,,
2026-12-02T21:17:58.662Z,Storing chunks of size 20 ...,162896,446600,0,0,0,17400,0,0,,0.1151,,
2026-12-02T21:18:00.665Z,Storing chunks of size 20 ...,162896,461900,0,0,0,15300,0,0,,0.1309,,
2026-12-02T21:18:02.668Z,Storing chunks of size 20 ...,162896,474100,0,0,0,12200,0,0,,0.1642,,
2026-12-02T21:18:04.672Z,Storing chunks of size 20 ...,162896,482400,0,0,0,8300,0,0,,0.2414,,
2026-12-02T21:18:06.676Z,Storing chunks of size 20 ...,162896,496600,0,0,0,14200,0,0,,0.1411,,
2026-12-02T21:18:08.680Z,Storing chunks of size 20 ...,162896,511500,0,0,0,14900,0,0,,0.1345,,
2026-12-02T21:18:10.684Z,Storing chunks of size 20 ...,162896,511500,0,0,0,0,0,0,,,,
```
