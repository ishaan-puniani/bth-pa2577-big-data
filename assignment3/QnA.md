# Assignment 3 Q&A: Monitoring the All-at-Once Clone Detector (assignment3-master branch)

Preparation for the written submission, the statistics report and the meeting. This file is for the `assignment3-master` branch; the other assignment 3 branch has its own version.

## How to use this

The course material ("Assignment Submission: All at Once Clone Detector") asks for written answers plus a statistics report, and says a meeting may be scheduled where you run and explain the application. Be prepared to answer questions about: your modifications to cljDetector, your MonitorTool, the collected statistics and what they imply, and possible future improvements.

- Answers are written to be said aloud in about 30 seconds. Learn the point, not the wording.
- Answers about results are **expected behaviour, reasoned from the code**. Replace them with what MonitorTool showed in your runs (`monitor-data/samples.csv`, `status.log`, the page on port 8081).
- Before the meeting, run `SOURCEDIR=/usr/src/app/test/data CHUNKSIZE=5 bash scripts/run-all-at-once.sh` and have MonitorTool (port 8081) open, so you can show it live.
- Course author's reference numbers (full corpus, CHUNKSIZE 20, laptop): about 132 000 files (1 min), 18 million chunks (about 1 h), 586 000 candidates (20 min), 25 000 clones (expansion 6 h 20 min).

## Branch differences

| Part | assignment3-minimal | assignment3-master |
| --- | --- | --- |
| `ts-println` → `addUpdate!` → `statusUpdates` | Yes | Yes |
| MonitorTool (counts, status updates, time per unit, trend analysis, derived statistics, web page, CSV) | Yes | Yes (identical code) |
| `all-at-once.yaml` with `monitor-tool` | Yes | Yes |
| Index on `chunks.chunkHash` (before candidates) | No | Yes, own status update "Indexing chunks..." |
| Index on `candidates.instances.fileName` (after `$out`) | No | Yes, own status update "Indexing candidates..." |
| `TZ` for local timestamps | No (UTC) | Yes (`Europe/Stockholm` by default) |
| Assignment 2 code underneath | `minimal` | `master` |

## cljDetector: how it works

#### Q: What are the steps of cljDetector?
`-main` runs: `maybe-clear-db` (drops the four collections), `maybe-read-files` (store all files, then chunkify and store all chunks), `maybe-detect-clones` (identify candidates, then expand them into clones), `maybe-list-clones` (only with the LIST argument: join clones with their source), then prints a summary of the counts.

#### Q: How does that map to MapReduce?
Reading and chunkifying files is the "Transform" map; storing chunks in MongoDB is the reduce into a dictionary of hash → chunks. Identifying candidates is the "Match Detection" filter (a database aggregation). Expansion is the "Expand" reduce. Listing clones is the "Format" map, a database `$lookup` join.

#### Q: What is a chunk here?
A map `{fileName, startLine, endLine, chunkHash}` where `chunkHash` is the MD5 of CHUNKSIZE (20 in `all-at-once.yaml`) consecutive non-empty, comment-free lines. One chunk starts at every line, so a file gives about (content lines − CHUNKSIZE) chunks.

#### Q: How are candidates found?
One MongoDB aggregation on `chunks`: `$group` by `chunkHash` collecting all `{fileName, startLine, endLine}` instances, `$match` groups with more than one instance, `$out` into the `candidates` collection. So candidates appear all at once at the end of the step.

#### Q: How does the expansion ("beer") algorithm work?
Take one candidate, find all candidates that overlap it in the same files (`get-overlapping-candidates`, an aggregation), merge them into the clone, remove them from `candidates`, and repeat until nothing overlaps. Store the clone and take the next candidate. The candidates collection shrinks with every clone, so only one clone is kept in memory and the work moves to the database.

#### Q: Why did the "elegant" reduce-based expansion fail?
Every new candidate is compared with the growing list of clones (the "ramp" antipattern), so each step gets slower. Because the candidates come from a lazy database cursor, the cursor was not read for more than 10 minutes and MongoDB killed it (`MongoCursorNotFoundException`).

#### Q: What are lazy sequences, and why do they matter here?
`traverse-directory` and `chunkify` return lazy sequences: nothing is read or hashed until `store-files!` / `store-chunks!` consume them. That keeps memory low for 18 million chunks, but it also means the processing time shows up in the storage step, and a slow consumer can let a database cursor time out.

#### Q: Why does monitoring need to be a separate container?
In the cloud you may not see the terminal of the detector. The database already holds all state (each step adds documents), so a separate process can observe progress through it without touching the detector, and it keeps running after the detector container has finished.

## Your modifications to cljDetector (both branches)

#### Q: What did you change in `ts-println`?
It still prints the timestamp and the arguments. It then calls `storage/addUpdate!` with the same timestamp string and the arguments joined with spaces. The call is wrapped in try/catch: if the database write fails, an error is printed and clone detection continues.

#### Q: What does `addUpdate!` store?
One document per message in the new collection `statusUpdates`: `{timestamp, message, time}`. `timestamp` is the `LocalDateTime` string as printed; `time` is a `java.util.Date` (a real BSON date) so the monitor can compute durations and sort reliably.

#### Q: Why is `statusUpdates` not cleared by `clear`?
`clear-db!` only drops the four data collections, and I left it unchanged. The first status update ("Clearing database...") is written before `clear-db!` runs, so clearing `statusUpdates` there would delete it. The downside is that updates from earlier runs stay in the collection; MonitorTool shows them with their timestamps.

#### Q: Each storage function calls `mg/connect`. Is that a problem?
It opens a new connection pool per call and never closes it. For about ten status updates per run that is harmless, so `addUpdate!` follows the existing style. A shared connection (for example a `delay`) would be cleaner.

## MonitorTool

#### Q: What does MonitorTool do?
A Node.js container that, every 10 seconds (`SAMPLE_INTERVAL`), counts the documents in `files`, `chunks`, `candidates` and `clones`, reads new `statusUpdates`, prints one line per sample, appends it to `monitor-data/samples.csv`, and serves a web page on port 8081 with tables and charts. It also writes status updates to `monitor-data/status.log`.

#### Q: Why Node.js?
The task allows any language; Node.js has a good MongoDB driver, I already used it for the CodeStreamConsumer, and a small Express app gives a web page with charts without extra tools.

#### Q: How do you count 18 million chunks every 10 seconds?
`estimatedDocumentCount()` reads the collection's metadata instead of scanning documents, so it costs the same for 10 or 18 million documents. It can lag slightly behind during bulk inserts.

#### Q: How do you find new status updates?
I poll `statusUpdates` for documents with `_id` greater than the last one seen, sorted by `_id`. ObjectIds increase with insertion time, and there is a single writer. Change streams would push updates instead, but they need a replica set and the compose file runs a standalone MongoDB.

#### Q: How do you calculate processing time per unit?
For each sampling interval and collection: delta = count now − count at the previous sample, and ms per unit = interval length / |delta|. Candidates are tracked twice: "created" (the `$out` step) and "consumed" (removed during expansion), because consumption is the expansion speed.

#### Q: How do you decide whether time per unit increases, and whether linearly or exponentially?
For each series I take the points (units processed so far, ms per unit) and fit two models by least squares: linear y = a + b·x, and exponential y = A·e^(k·x) (a linear fit on ln y). Trend: if the linear fit changes by more than 10% of the mean over the observed range, it is increasing or decreasing; otherwise roughly constant. Shape: exponential if its R² (computed on y itself, so both are comparable) beats the linear R² by more than 0.05, otherwise linear.

#### Q: What are the derived statistics?
Chunks per file, average clone size (lines of the first instance) and instances per clone (an aggregation on `clones` once a minute), candidates consumed per clone, expansion progress (consumed / peak candidates), and an estimated time left for expansion (remaining candidates / recent consumption rate).

#### Q: What does the web page show?
Current step (latest status update), counts with change, rate and ms per unit for the last interval, the derived statistics, the trend table, charts of ms per unit against units processed for each series, counts over time, and all status updates with the time until the next one (step durations). JSON is at `/api/samples` and `/api/stats`.

#### Q: What are the limits of your measurements?
- An interval mixes everything that happened in it; only the collection that changes in the current step gives a meaningful time per unit.
- Candidates appear in a single `$out`, so "candidates created" is one data point, not a curve; its time comes from the step duration.
- Chunks are inserted in batches of 100, and the counts are estimates, so very short intervals are noisy.
- MonitorTool does not show which processes use most CPU (the task mentions this); `docker stats` shows that per container.

## Branch-specific questions (assignment3-master)

#### Q: What did you change beyond the task?
Two things. Indexes: `storage/index-chunks!` creates an index on `chunks.chunkHash` before candidates are identified, and `storage/index-candidates!` creates one on `candidates.instances.fileName` after the `$out`. Each step is announced with `ts-println`, so MonitorTool shows how long building the index takes. Timezone: `TZ` (default `Europe/Stockholm`) for the detector, so the timestamps show local time.

#### Q: Why those two indexes?
The background (notice 3) reports that they improve execution time significantly. The `candidates` index matters most: `get-overlapping-candidates` starts with a `$match` on `instances.fileName` for every query during expansion, and without an index that is a scan of all remaining candidates each time.

#### Q: Why is the candidates index created after identifying candidates?
`clear` drops `candidates`, and the collection only exists once the aggregation's `$out` has written it. So the index can only be built afterwards.

#### Q: Doesn't an index slow down inserts?
Yes, every insert also updates the index. That is why the `chunkHash` index is created after all chunks are stored, not before: chunk storage runs at the same speed as without it, and the index is built once. Building an index on 18 million chunks takes time; that cost is visible as its own step in MonitorTool.

#### Q: Does the `chunkHash` index help the `$group`?
Not necessarily: `$group` reads every chunk anyway. An index helps when a stage can use it, for example a `$sort` on `chunkHash` before the group. I added it because the course author reported a clear improvement; whether it helps here is something to measure (compare the "Identifying Clone Candidates" step duration with a minimal-branch run).

#### Q: How does the JVM pick up `TZ`?
On Linux the JVM sets its default time zone from the `TZ` environment variable, and `LocalDateTime/now` uses that default. Java ships its own time-zone database, so the image needs no extra OS packages.

#### Q: What expansion trend do you expect on this branch?
With the `instances.fileName` index, each overlap query only touches candidates in the same files, so time per consumed candidate should be much lower and roughly constant, varying with how many instances and overlaps a candidate has rather than with how many candidates remain.

## Submission questions and report: model answers

The report must summarise the collected data and *discuss* why you get these results, including how the implementation, tools and database influence them. Include a sample of the raw data (about the first 100 lines of `monitor-data/samples.csv`).

#### Q: What have you measured so far?
Two runs on this branch, saved in `measurements/assignment3/` (`samples.csv`, `status.log`, `stats.json` from MonitorTool):

| Run | Files | Chunks | Candidates | Clones | Total time |
| --- | --- | --- | --- | --- | --- |
| Smoke test (`test/data`, CHUNKSIZE 5) | 2 | 143 | 21 | 4 | under 1 s |
| eclipse_SDK (CHUNKSIZE 20) | 22 634 | 3 394 852 | 39 689 | 2 671 | 12 min 40 s |

eclipse_SDK step durations (from the status updates): storing files 13 s, storing chunks 9 min 6 s, indexing chunks 10 s, identifying candidates 2 min 52 s, indexing candidates 0.2 s, expanding 18 s. The smoke test gives the same four A/B clones as assignment 2. The full corpus run is still to come.

Sampling every 10 s was too coarse for the short steps: expansion got only two samples. The full run uses `SAMPLE_INTERVAL=2`.

#### 1. Can you process the entire Qualitas Corpus? If not, what makes cljDetector fail, and how could you avoid it?
Expected: with the "beer" expansion it can finish, but it takes many hours (the course author needed about 7.5 h, mostly in expansion). What threatens the run:
- Expansion runs one aggregation per candidate, dispatched one at a time from a single Clojure thread, while MongoDB uses only a couple of cores.
- Without indexes, each overlap query scans the remaining candidates.
- Long-lived lazy cursors can time out (the elegant expansion failed with `MongoCursorNotFoundException`).
- Each storage call opens a new connection that is never closed.
- In a Codespace, the idle timeout (at most 4 h) can stop the run.

Remedies: indexes on `chunkHash` and `instances.fileName`, parallel expansion with a second reduce that merges overlapping clones, doing the whole expansion as an aggregation pipeline, a shared connection, and running on a VM or with a longer timeout.
- *minimal:* runs the given algorithm; expect expansion to dominate.
- *master:* indexes added; expect a shorter expansion step.

*Measured on eclipse_SDK (about 14% of the corpus's Java files):* the whole run took 12 min 40 s, and expansion only 18 s, far less than the author's numbers suggest. Chunk storage (9 min) and candidate identification (3 min) dominated, so with the indexes the full corpus is expected to finish in a few hours rather than 7.5. To be confirmed by the full run.

#### 2a. Is the time to generate chunks constant, or does it vary with the number of chunks already generated?
Expected: roughly constant on average, with variation from file to file. Each chunk is computed from its own file only (a map over files), and chunks are appended in batches of 100 with no secondary index, so earlier chunks do not slow down new ones (apart from the `_id` index, a B-tree with O(log n) inserts). Within a file, `chunkify-file` calls `nthrest` from the start of the file for every chunk, so a long file costs more per chunk than a short one. Because files arrive in directory order, the curve should show bumps for systems with large files, not a steady upward trend.

*Measured (eclipse_SDK):* no increase. 3.39 million chunks took 9 min 6 s, about 0.16 ms per chunk on average. The median per 10-s interval was 0.22 ms in the first third of the chunks, 0.18 ms in the second and 0.12 ms in the last, with single spikes up to 1.7 ms. So it is roughly constant, if anything slightly decreasing, with bumps from file size.

#### 2b. Is the time to generate clone candidates constant, or does it vary with the number of candidates already generated?
Candidates are not generated one at a time. A single aggregation groups all chunks by `chunkHash` and writes the result with `$out`, so all candidates appear at once. MonitorTool sees one jump; the time per candidate is the step duration divided by the number of candidates. The cost depends on the total number of chunks (grouping 18 million documents, possibly spilling to disk), not on the number of candidates so far.

*Measured (eclipse_SDK):* MonitorTool showed 0 candidates for the whole 2 min 52 s of the step, then 39 689 at once. That is about 4.3 ms per candidate, or 0.05 ms per chunk grouped.

#### 2c. Is the time to expand candidates constant, or does it vary with the number of expanded clones or remaining candidates?
It depends on the remaining candidates, not on the clones already stored, because clones are never queried during expansion.
- *minimal:* each overlap query scans all remaining candidates, so time per consumed candidate should start high and decrease roughly linearly as candidates are removed. Expansion gets faster as it goes.
- *master:* with the index, each query only touches candidates in the same files, so time per candidate should be low and roughly constant.

Each clone also takes several queries (repeat until nothing overlaps), so clones with many instances or long overlap chains cost more.

*Measured (eclipse_SDK, master):* 39 689 candidates were expanded into 2 671 clones in 18 s, about 0.45 ms per candidate or 6.6 ms per clone. The two 10-s samples both gave 0.52 ms per candidate, consistent with a roughly constant cost, but two points are not enough for a trend; see the full run.

#### 2d. What is the average clone size? How can it predict progress during expansion?
Read "Average clone size" and "Candidates consumed per clone" from MonitorTool. A clone of L lines covers about L − CHUNKSIZE + 1 chunk positions, and each position is one candidate, so larger clones consume more candidates. Remaining clones ≈ remaining candidates / candidates consumed per clone, and time left ≈ remaining candidates / current consumption rate (shown as the estimated time left). From the author's numbers: 586 000 candidates for 25 000 clones is about 23 candidates per clone.

*Measured (eclipse_SDK):* average clone size 41.7 lines (first instance), 2.44 instances per clone, 7.15 candidates consumed per clone.

#### 2e. What is the average number of chunks per file? How can it predict progress during read, chunkify and candidates?
Read "Chunks per file" from MonitorTool after the chunk step (the author's numbers give about 18 000 000 / 132 000 ≈ 136). All files are stored before chunking starts, so once the files count is known, expected chunks ≈ files × chunks per file (taken from an earlier run or a subset such as eclipse_SDK), and chunk progress = chunks so far / expected chunks. Candidate identification is one aggregation whose time scales with the number of chunks, so a previous run's chunks-per-second rate for that step predicts its duration.

*Measured (eclipse_SDK):* 150 chunks per file (3 394 852 / 22 634), at CHUNKSIZE 20.

## Future improvements and tricky follow-ups

#### Q: What would you improve first?
1. Parallelise expansion: several workers take candidates at the same time, followed by a second reduce that merges clones that overlap (the background suggests this).
2. Indexes on `chunks.chunkHash` and `candidates.instances.fileName` (done on `assignment3-master`).
3. One shared database connection instead of `mg/connect` in every storage call.
4. Parallel chunkify (`pmap` or worker threads), and chunkify without `nthrest` from the start of the file for each chunk.
5. Do the whole expansion as a MongoDB aggregation pipeline, so the database parallelises it.
6. MonitorTool: per-container CPU (from the Docker API or cAdvisor), samples stored in the database, and Grafana-style dashboards.

#### Q: Why does MongoDB use several cores but cljDetector only about two?
The detector dispatches one request at a time from a single thread (the other busy JVM thread is most likely the garbage collector). The database parallelises each query internally. The database node therefore benefits from more CPUs, and the detector is the bottleneck that needs parallelising.

#### Q: Does CHUNKSIZE change the number of chunks?
Hardly: there is one chunk per line, so a larger CHUNKSIZE only removes about CHUNKSIZE chunks at the end of each file. It sets the minimum clone length and the amount of text per MD5 hash.

#### Q: `chunkify-file` uses `(range (- (count filteredLines) chunkSize))`. Anything odd?
That gives count − CHUNKSIZE chunks, but count − CHUNKSIZE + 1 positions exist, so the last possible chunk of every file is skipped: an off-by-one. A clone that ends exactly at the end of a file is reported one line short, or missed if it is exactly CHUNKSIZE lines long.

#### Q: Why poll instead of using MongoDB change streams?
Change streams need a replica set; the compose file runs a standalone MongoDB. Polling every 10 seconds with a cheap count and an `_id` range query costs almost nothing.

#### Q: Does MonitorTool itself slow down the detector?
Very little: four metadata counts, one small query per 10 seconds, and a clone aggregation once a minute over at most some tens of thousands of documents. The interval can be raised with `SAMPLE_INTERVAL`.

#### Q: How would you check the monitoring is correct?
Compare MonitorTool's final counts with cljDetector's own summary (`print-statistics`) and with `mongosh` (`db.chunks.countDocuments()`), and compare step durations with the timestamps printed in the detector's terminal.

#### Q: How would you scale this to much more data?
Shard the `chunks` and `candidates` collections by hash in a MongoDB cluster, run chunkify as a parallel map over files on several nodes, and let several expansion workers take candidates from the shared collection. Monitoring stays the same, since it only reads counts from the database.

#### Q: What makes this a Big Data problem, and what did the all-at-once approach change?
Volume (about 18 million chunks) and the need to compare everything with everything. Moving from file-by-file to all-at-once replaced pairwise comparisons with hashing and a database grouping, which removes the O(n²) comparison. The remaining hard part is expansion, which is why it dominates the run time.
