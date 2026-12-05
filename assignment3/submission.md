# Assignment 3 submission: All-at-Once Clone Detector with MonitorTool

Branch `assignment3-minimal`: only what the task asks for, with no extra indexes or algorithm changes. Full Qualitas Corpus (163 589 Java files in the volume, 162 896 read), CHUNKSIZE 20, in a GitHub Codespace (4 cores, 16 GB RAM), 2–5 December 2026. MonitorTool sampled the database every 2 s.

## Summary of the run

| Step | Started (UTC) | Duration | Result | Time per unit |
| --- | --- | --- | --- | --- |
| Storing files | 2 Dec 21:14:54 | 2 min 14 s | 162 896 files | 0.82 ms per file |
| Storing chunks | 2 Dec 21:17:08 | 58 min 47 s | 18 211 863 chunks (111.8 per file) | 0.19 ms per chunk on average |
| Identifying candidates (2nd attempt) | 3 Dec 09:11:09 | 47 min 51 s | 586 086 candidates | 4.9 ms per candidate (0.16 ms per chunk grouped) |
| Expanding candidates | 3 Dec 09:59:00, resumed 5 Dec 16:37:36 | 2 h 53 min (1 h 51 min + 1 h 02 min) | 24 963 clones | 17.8 ms per candidate consumed on average |
| **Total** | | **about 4 h 42 min of processing** | | |

The result matches the course author's run: 586 086 candidates and about 25 000 clones.

The run was interrupted twice by the Codespace's idle timeout, never by cljDetector itself:

1. During candidate identification (2 Dec, about 22:32). Files and chunks were already stored, so it was resumed with `lein run NoRead`, which skips clearing and reading and starts at candidate identification.
2. During expansion (3 Dec, about 11:50, with 61% of the candidates consumed). Expansion works directly on the `candidates` collection (take one candidate, remove everything overlapping it, store the clone), so it was resumed by calling the existing `cljdetector.process.expander/expand-clones` without any code change. At most the one clone being expanded at the moment of the stop can be incomplete.

Raw data: `measurements/assignment3-minimal/full-run/`:
- `part1-*`: files and chunks
- `part2-*`: candidates and the first 1 h 51 min of expansion
- `part3-*`: the resumed expansion
- `*-status.log`: the `statusUpdates`
- `*-stats.json`: MonitorTool's trend fits
- `final-db-stats.txt`: final counts and clone sizes

Comparison run: `measurements/assignment3-minimal/eclipse_SDK-chunk20/` (and the same system on the `assignment3-master` branch).

## 1. Are you able to process the entire Qualitas Corpus?

**Yes, but only in about 4 h 42 min of processing, and not in one go.** All 162 896 files were read and chunked, all 586 086 candidates were identified and all were expanded into 24 963 clones. What actually stopped the run, twice, was the environment's idle timeout, because no single step is short and the whole job runs as one long process.

The main issues:

- **Expansion is sequential and query-bound (2 h 53 min, 61% of the time).** `expand-clones` takes one candidate at a time and runs one aggregation per expansion step from a single Clojure thread. MongoDB does the work while the detector waits, so only about one core is busy.
- **No indexes.** The overlap query starts with a `$match` on `instances.fileName`, and without an index every query scans all remaining candidates. On eclipse_SDK, the same algorithm with indexes (`assignment3-master`) expanded 4.4 times faster (see 2c).
- **Candidate identification does not fit in memory.** One `$group` over 18.2 million chunks, pushing every instance, used up to about 7.7 GB of RAM in MongoDB and spilled temporary data to disk. On the Codespace's disk it took 48 minutes, more than twice the course author's 20.
- **Everything is one long, stateful run.** All steps run in one process, and an interruption loses the work of the current step. Only by chance (the data lives in MongoDB, and expansion consumes candidates in place) could ours be resumed.
- Smaller issues: every storage call opens a new MongoDB connection that is never closed, long lazy cursors can time out (the course's "elegant" expansion failed this way), and `estimatedDocumentCount` drifted after the unclean shutdowns (473 candidates and 24 946 clones estimated, against 0 and 24 963 counted exactly).

How to avoid them:

1. Indexes on `chunks.chunkHash` and `candidates.instances.fileName`: 4.4 times faster expansion on eclipse_SDK.
2. Parallel expansion: split candidates by file or hash range, expand in several workers, and merge overlapping clones at the end.
3. Make every step resumable and checkpointed (the `NoRead` flag is a start), and run long jobs on a VM rather than an interactive environment with an idle timeout.
4. Pre-sort or partition chunks by hash before grouping, so candidate identification does not have to hold everything at once.
5. Reuse one database connection and avoid long-lived cursors.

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

**Per candidate it is roughly constant; per clone it falls about 80-fold. It depends on the remaining candidates, not on the clones already found.**

| Candidates remaining | Time per consumed candidate | Consumed per second | New clones | Time per new clone | Candidates per clone |
| --- | --- | --- | --- | --- | --- |
| 600 k–550 k | 19.1 ms | 52.3 | 118 | 5.82 s | 305 |
| 550 k–500 k | 17.7 ms | 56.5 | 194 | 4.56 s | 258 |
| 500 k–450 k | 17.1 ms | 58.3 | 272 | 3.15 s | 184 |
| 450 k–400 k | 17.6 ms | 56.7 | 401 | 2.20 s | 125 |
| 400 k–350 k | 18.8 ms | 53.3 | 572 | 1.64 s | 87 |
| 350 k–300 k | 18.1 ms | 55.2 | 715 | 1.27 s | 70 |
| 300 k–250 k | 20.0 ms | 50.1 | 1 057 | 0.94 s | 47 |
| 250 k–200 k | 18.7 ms | 53.4 | 1 542 | 0.61 s | 33 |
| 200 k–150 k | 15.7 ms | 63.5 | 1 927 | 0.41 s | 26 |
| 150 k–100 k | 17.5 ms | 57.1 | 2 826 | 0.31 s | 18 |
| 100 k–50 k | 17.4 ms | 57.3 | 4 249 | 0.21 s | 12 |
| 50 k–0 | 15.7 ms | 63.7 | 10 724 | 0.07 s | 5 |

(Intervals of the 2-s samples grouped by the number of candidates remaining; the gap during the Codespace stop is excluded.) MonitorTool's fits agree: time per consumed candidate is classified as decreasing with a linear shape, but with a tiny R² (0.008), so in practice it is flat with noise. Time per new clone is clearly decreasing (R² 0.72 for the resumed part).

Why per candidate it is flat, although the overlap query gets cheaper:

- Each expansion step runs one aggregation whose first stage is a `$match` on `instances.fileName`. Without an index that is a scan of all remaining candidates, so one query costs roughly in proportion to the candidates left. That cost falls about tenfold over the run.
- But each query also consumes fewer candidates over time. The first clones are huge (whole files duplicated between versions of the same system; up to 5 304 lines), and each one swallows hundreds of candidates. The last ones are small, about 5 candidates each.
- The two effects roughly cancel per candidate. Per clone they add up: 5.8 s per clone at the start, 0.07 s at the end.
- The number of clones already stored has no effect, because clones are only inserted, never queried during expansion.

**Comparison on the same data: eclipse_SDK (22 634 files, CHUNKSIZE 20) on both branches.** Both find 39 689 candidates and 2 671 clones.

| Step | `assignment3-minimal` (no indexes) | `assignment3-master` (indexes on `chunkHash` and `instances.fileName`) |
| --- | --- | --- |
| Storing files | 22 s | 13 s |
| Storing chunks | 9 min 28 s | 9 min 6 s |
| Indexing chunks | - | 10 s |
| Identifying candidates | 2 min 44 s | 2 min 52 s |
| Expanding | **1 min 20 s (2.0 ms per candidate)** | **18 s (0.45 ms per candidate)** |
| Total | 13 min 55 s | 12 min 40 s |

The indexes make expansion 4.4 times faster and do not help candidate identification (the `$group` reads every chunk anyway). Without the index, the time per candidate depends on the size of the collection: 2.0 ms with 40 k candidates (eclipse_SDK) against about 18 ms with 586 k (full corpus).

### 2d. What is the average clone size, and how can it predict progress?

**53.2 lines on average (first instance, inclusive), 2.91 instances per clone, 23.5 candidates consumed per clone** (586 086 / 24 963). The largest clone is 5 304 lines. eclipse_SDK alone: 41.7 lines, 2.44 instances, 14.9 candidates per clone.

Use: each clone of L lines covers about L − CHUNKSIZE + 1 chunk positions, and each position is a candidate, so the clone size gives the candidates consumed per clone. Then remaining clones ≈ remaining candidates / candidates per clone, and time left ≈ remaining candidates / consumption rate (MonitorTool's "Estimated time left for expansion"). Two lessons from the run:
- The clone size is not stable during expansion. The first clones averaged about 300 lines and 233 candidates each, so an estimate in clones made early would be far too low (about 2 500 clones instead of 24 963).
- An estimate in candidates works well here, because the time per candidate is roughly constant. After 40 minutes it predicted about 2.7 h for the whole expansion; the actual time was 2 h 53 min.

### 2e. What is the average number of chunks per file, and how can it predict progress?

**111.8 chunks per file** (18 211 863 chunks / 162 896 files) at CHUNKSIZE 20. eclipse_SDK alone gives 150 per file, so the corpus average is lower than that of one large system.

Use: all files are stored before chunking starts, so the file count is known early. Expected chunks ≈ files × chunks per file (from an earlier run or a sample), chunk progress = chunks stored / expected chunks, and time left = remaining chunks / current chunk rate. Candidate identification is one aggregation over all chunks, so its duration can be predicted from the chunk count and an earlier run's grouping rate (here about 6 300 chunks per second on the full corpus, 20 700 on eclipse_SDK, where the data fits in memory).

### Why these results: implementation, tools and database

- **The database does most of the work.** Chunk storage is limited by the Clojure side (chunking, about one core). Candidate identification and expansion are limited by MongoDB, with the detector waiting.
- **Indexes decide the expansion speed.** Without them every overlap query scans the remaining candidates: 4.4 times slower on eclipse_SDK, and the cost per candidate grows with the collection size (2.0 ms at 40 k candidates, about 18 ms at 586 k).
- **The order of the data matters.** Candidates are taken in collection order, and the largest clones come first, so time per clone falls steeply while time per candidate stays flat.
- **`$out` makes candidate creation invisible to a counter.** Monitoring by counting documents only works for steps that write incrementally.
- **The environment matters.** The Codespace's disk made the spilling `$group` more than twice as slow as on the author's laptop, and its idle timeout interrupted the run twice. Estimated counts drifted after those unclean stops, which slightly affects MonitorTool's counts (it uses `estimatedDocumentCount` because exact counts on 18 million documents are too slow to take every 2 s).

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
