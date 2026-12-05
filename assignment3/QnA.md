# Assignment 3 Q&A: Monitoring the All-at-Once Clone Detector (assignment3-minimal branch)

Preparation for the written submission, the statistics report and the meeting. This file is for the `assignment3-minimal` branch; the other assignment 3 branch has its own version.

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

## Branch-specific questions (assignment3-minimal)

#### Q: Did you change anything in cljDetector besides `ts-println` and `addUpdate!`?
No. The clone detection algorithm, the storage functions and the database are as provided, so the statistics show the course's implementation. Only `all-at-once.yaml` changed: the `monitor-tool` service, a `build:` line, and `SOURCEDIR` / `CHUNKSIZE` that can be set from the shell.

#### Q: Your timestamps are a few hours off. Why?
The container runs in UTC and the JVM uses that. The task says it can be fixed in the Dockerfile but is not necessary; I left it. Setting `TZ` (as on the master branch) would fix it. MonitorTool's durations are not affected, since they use the stored `time` dates.

#### Q: Why didn't you add the indexes the background recommends?
This branch keeps the detector as provided, so the measured trends answer the questions about the given algorithm. The indexes are on the `assignment3-master` branch, and comparing the two runs shows their effect.

#### Q: What expansion trend did you see on this branch, and was it what you expected?
Expected: without an index, `get-overlapping-candidates` starts with a `$match` on `instances.fileName` that scans the whole remaining `candidates` collection for every query, so time per consumed candidate should fall as candidates are consumed. Observed: per *query* that is probably true, but per *candidate* it stayed flat at about 18 ms, because the early queries each consumed many candidates (huge clones) and the late ones few. Per *clone* it fell from 5.8 s to 0.07 s. See 2c.

## Submission questions and report: model answers

The report must summarise the collected data and *discuss* why you get these results, including how the implementation, tools and database influence them. Include a sample of the raw data (about the first 100 lines of `monitor-data/samples.csv`).

#### Q: What did your full run measure?
Full corpus on this branch, CHUNKSIZE 20, sampled every 2 s, 2–5 December 2026 (details and tables in `assignment3/submission.md`, data in `measurements/assignment3-minimal/full-run/`):

| Step | Duration | Result |
| --- | --- | --- |
| Storing files | 2 min 14 s | 162 896 files |
| Storing chunks | 58 min 47 s | 18 211 863 chunks (111.8 per file) |
| Identifying candidates | 47 min 51 s (2nd attempt) | 586 086 candidates (same as the course author) |
| Expanding | 2 h 53 min (resumed once) | 24 963 clones, 53.2 lines and 2.91 instances on average |
| Total | about 4 h 42 min | same candidates and about the same clones as the course author |

The Codespace idle timeout stopped the run twice. During candidate identification it was resumed with `lein run NoRead` (reuses the stored files and chunks). During expansion (61% done) it was resumed by calling the existing `expander/expand-clones`, which simply continues with the candidates left in the collection; no code change.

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

*Measured:* yes, in about 4 h 42 min of processing: files 2 min, chunks 59 min, candidates 48 min, expansion 2 h 53 min (61%). What stopped it, twice, was the Codespace idle timeout, not cljDetector. Candidate identification needed up to about 7.7 GB of RAM in MongoDB and spilled to disk (48 min, twice the author's 20). On eclipse_SDK the indexes (`assignment3-master`) made expansion 4.4 times faster.

#### 2a. Is the time to generate chunks constant, or does it vary with the number of chunks already generated?
Expected: roughly constant on average, with variation from file to file. Each chunk is computed from its own file only (a map over files), and chunks are appended in batches of 100 with no secondary index, so earlier chunks do not slow down new ones (apart from the `_id` index, a B-tree with O(log n) inserts). Within a file, `chunkify-file` calls `nthrest` from the start of the file for every chunk, so a long file costs more per chunk than a short one. Because files arrive in directory order, the curve should show bumps for systems with large files, not a steady upward trend.

*Measured:* roughly constant, no upward trend: 0.13–0.29 ms per chunk per 2 M chunks, with the last 2 M the fastest (0.13 ms). Slow stretches matched systems with large files (e.g. `jtopen`, detector at 100% CPU, MongoDB idle).

#### 2b. Is the time to generate clone candidates constant, or does it vary with the number of candidates already generated?
Candidates are not generated one at a time. A single aggregation groups all chunks by `chunkHash` and writes the result with `$out`, so all candidates appear at once. MonitorTool sees one jump; the time per candidate is the step duration divided by the number of candidates. The cost depends on the total number of chunks (grouping 18 million documents, possibly spilling to disk), not on the number of candidates so far.

*Measured:* 0 candidates for 47 min 51 s, then 586 086 at once: 4.9 ms per candidate, 0.16 ms per chunk grouped. MongoDB used up to about 7.7 GB RAM and temporary disk space.

#### 2c. Is the time to expand candidates constant, or does it vary with the number of expanded clones or remaining candidates?
It depends on the remaining candidates, not on the clones already stored, because clones are never queried during expansion.
- *minimal:* each overlap query scans all remaining candidates, so a query gets cheaper as candidates are removed. Measured, though, time per consumed candidate stayed flat (about 18 ms) because early queries consume many more candidates each; time per clone fell about 80-fold.
- *master:* with the index, each query only touches candidates in the same files, so time per candidate should be low and roughly constant.

Each clone also takes several queries (repeat until nothing overlaps), so clones with many instances or long overlap chains cost more.

*Measured:* per consumed candidate roughly flat, 15.7–20.0 ms in every 50 k step from 586 k to 0 remaining (fit: R² 0.008). Per new clone it fell from 5.8 s to 0.07 s, because the first clones were huge (305 candidates each) and the last small (5 each). Explanation: without an index each query scans the remaining candidates, so a query gets about ten times cheaper over the run, but it also consumes fewer candidates per query; the two effects cancel per candidate. Comparison on eclipse_SDK: 2.0 ms per candidate here, 0.45 ms with indexes on master; and 2.0 ms at 40 k candidates against about 18 ms at 586 k shows the cost growing with the collection size.

#### 2d. What is the average clone size? How can it predict progress during expansion?
Read "Average clone size" and "Candidates consumed per clone" from MonitorTool. A clone of L lines covers about L − CHUNKSIZE + 1 chunk positions, and each position is one candidate, so larger clones consume more candidates. Remaining clones ≈ remaining candidates / candidates consumed per clone, and time left ≈ remaining candidates / current consumption rate (shown as the estimated time left). From the author's numbers: 586 000 candidates for 25 000 clones is about 23 candidates per clone.

*Measured:* 24 963 clones, 53.2 lines on average (first instance, inclusive), 2.91 instances per clone, 23.5 candidates per clone (author: about 23); largest 5 304 lines. Early clones averaged about 300 lines, so an estimate in clones made early is far too low; an estimate in candidates (time per candidate is flat) predicted 2.7 h after 40 min, actual 2 h 53 min.

#### 2e. What is the average number of chunks per file? How can it predict progress during read, chunkify and candidates?
Read "Chunks per file" from MonitorTool after the chunk step (the author's numbers give about 18 000 000 / 132 000 ≈ 136). All files are stored before chunking starts, so once the files count is known, expected chunks ≈ files × chunks per file (taken from an earlier run or a subset such as eclipse_SDK), and chunk progress = chunks so far / expected chunks. Candidate identification is one aggregation whose time scales with the number of chunks, so a previous run's chunks-per-second rate for that step predicts its duration.

*Measured:* 111.8 chunks per file (18 211 863 / 162 896); eclipse_SDK alone gives 150.

#### Q: How did you resume the run after the Codespace stopped?
Everything lives in MongoDB, so nothing in memory was needed. After the stop during candidate identification: `lein run NoRead` (no clear, no read; starts at "Identifying Clone Candidates"). After the stop during expansion: `lein run -m clojure.main -e "(require 'cljdetector.core) (cljdetector.process.expander/expand-clones)"`, because `expand-clones` just loops "take any remaining candidate, expand, remove, store" until the collection is empty. At most the one clone being expanded at the moment of the stop can be incomplete.

#### Q: Why do MonitorTool's counts differ slightly from the final counts?
MonitorTool uses `estimatedDocumentCount` (collection metadata, instant even for 18 million chunks). After the Codespace's unclean shutdowns the metadata drifted: 473 candidates and 24 946 clones estimated, against 0 and 24 963 with exact `countDocuments`. Exact counts every 2 s would load the database too much.

#### Q: How does your run compare with the master branch?
Same system (eclipse_SDK), same CHUNKSIZE: the same 39 689 candidates and 2 671 clones; expansion 1 min 20 s here against 18 s with master's two indexes (4.4 times faster); chunks and candidates take about the same time on both, because the `$group` reads every chunk anyway.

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
