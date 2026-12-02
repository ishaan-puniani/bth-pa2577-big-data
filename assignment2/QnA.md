# Assignment 2 Q&A: Code Stream Clone Detector (master branch)

Preparation for the written submission and the oral questions. This file is for the `master` branch; the other branch has its own version. Written answers in full: https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH

## How to use this

The course material says to be prepared to answer questions about four things: your CloneDetector implementation, how accurately it finds clones, the timing statistics and what they imply, and possible future improvements. Every question below falls under one of these.

- Answers are written to be said aloud in about 30 seconds. Learn the point, not the wording.
- Before the session, run `bash scripts/run-test-stream.sh` on this branch and have `/` and `/timers` open (port 8080), so you can show results instead of describing them.
- Compare with the untouched course code: `git diff original <this branch> -- Containers/CodeStreamConsumer`.

## Be prepared to discuss

The course says: *Be prepared to answer questions about your implementation of the CloneDetector, your implementation's ability to accurately identify clones, timing statistics and what they may imply, and possible future improvements.* For each, the point to make and what to have on screen. The details are in the sections below.

| Topic | Be ready to say | Have open |
| --- | --- | --- |
| Your implementation of the CloneDetector | The pipeline: preprocess, chunk, filter, expand, consolidate, store. What `#filterCloneCandidates` (`Map` index of the compared file's chunks), `#expandCloneCandidates` and `#consolidateClones` do, and why `matchDetect()` and `Clone.isNext()` were changed. | `CloneDetector.js`, `Clone.js` |
| Its ability to accurately identify clones | A then B gives exactly the four clones in B.java: 1-12 → A:24, 4-10 → A:15, 50-56 → A:41, 60-73 → A:60. Limits: only type 1 clones, no clones inside one file, nothing shorter than CHUNKSIZE (5) lines, a file sent twice is reported as a clone of itself. | `scripts/run-test-stream.sh` and the `/` page |
| Timing statistics and what they may imply | In the corpus run, time per line rose from 27 µs (first 1 000 files) to 792 µs (files 19 001-20 000), about 30 times, roughly linearly; heap grew from 15 MB to about 200 MB. Each new file is compared with every stored file, so the cost per file grows with the number of files and the total quadratically. CPU time was the first limit, not memory. The measured `minimal` run was 5-9× faster than this branch: 88% of files have no chunks (course comment-regex bug), and this branch still builds a `Map` for every stored file. | `/timers` charts, `measurements/samples.csv`, the table under "What did you measure in the long run?" |
| Possible future improvements | In order, with the gain: a global chunk-hash dictionary (cost per file independent of stored files), a database instead of memory (bounded memory, survives restarts), a queue with back-pressure, paginated pages. | "Future improvements" below |

Practise the follow-ups too: why a fix works, what it costs, and what still breaks at scale.

## Branch differences

`minimal` changes only what the TODOs ask for. `master` adds fixes for accuracy, speed and robustness. Know which column is yours.

| Part | minimal | master | Why master differs |
| --- | --- | --- | --- |
| `#filterCloneCandidates` | Every chunk compared with every chunk: `filter().map().flat()` | Chunks of the compared file indexed in a `Map` by content; each hit confirmed with `#chunkMatch()` | Fewer comparisons per file pair in theory; measured slower on the corpus, because the `Map` is rebuilt for every stored file and most files have no chunks |
| `#expandCloneCandidates` | `reduce` + `find` + `maybeExpandWith()` over all of `file.instances` | Same `reduce`, but over the new candidates of one compared file only | A clone against one file is never extended with a clone against another file |
| `#consolidateClones` | `reduce` + `find` + `equals()` / `addTarget()` | Same | - |
| `matchDetect()` | Original loop: filter, expand, consolidate for each stored file | Filter and expand per stored file; consolidate once at the end | Allowed by the TODO ("re-write to your own liking") |
| `Clone.isNext()` | Original: source lines must continue | Source **and** target lines must continue, same target file | Fixes B 4-10 being reported at A:27 instead of A:15 |
| `CHUNKSIZE` | `process.env.CHUNKSIZE \|\| 5` | Parsed with `parseInt` | An env var is a string, so `i + chunkSize` would concatenate |
| Upload (`fileReceiver`) | Original shared formidable instance | One parser per request, error guard, temp file deleted | Shared parser can mix up concurrent uploads; `/tmp` fills up |
| Generator | Original + `REPEAT` mode | `REPEAT` mode + quoted paths + corpus check | Paths with spaces broke `curl` |
| `/timers`, `TimingStatistics.js` | Yes | Yes | - |
| A/B result for B 4-10 | A.java:27 | A.java:15 (correct) | `Clone.isNext()` change |

## Common questions

#### Q: What does the system consist of?
Two containers. `csgenerator` is a bash script that finds all `.java` files in the corpus volume and POSTs them one by one with `curl`. `csconsumer` is a Node.js/Express app that receives each file, detects clones against all earlier files, and shows the results on port 3000 (mapped to 8080).

#### Q: Why is the Qualitas Corpus in a Docker volume and not in an image?
The corpus is about 10 GB, of which about 1.5 GB is Java. A volume survives container restarts and can be mounted by several containers (`corpusgetter`, `csgenerator`), so it is downloaded and unpacked only once. In an image it would be copied on every rebuild.

#### Q: What does the bind mount of `src` in `stream-of-code.yaml` do?
It mounts the consumer's source folder from the host into `/app/src`. nodemon watches it and restarts the app when you edit a file, so no image rebuild is needed. A restart loses all in-memory state.

#### Q: How do the containers find each other?
Docker Compose puts both services on one network and the service name works as a hostname. The generator sends to `TARGET=cs-consumer:3000`.

#### Q: Which clone types does this detector find?
Type 1 (exact copies), ignoring whitespace, blank lines and comments, because lines are trimmed and comments removed before chunking. It does not find type 2 (renamed identifiers or literals) or type 3 (added or removed statements).

#### Q: What are the steps of the processing pipeline?
1. Preprocess: reject non-Java files (and already processed ones, although that check is disabled by the FIXME).
2. Transform: `#filterLines()` blanks out empty and comment lines; `#chunkify()` builds overlapping chunks of CHUNKSIZE content lines.
3. Match detection: find equal chunks, expand them, consolidate them.
4. Storage: `CloneStorage` keeps the clones with their original code; `FileStorage` keeps the file.

#### Q: What is a chunk, and why overlapping?
A chunk is CHUNKSIZE (5) consecutive non-empty lines. A new chunk starts at every line, so a clone is found wherever it starts. CHUNKSIZE is the smallest clone length that can be detected.

#### Q: Why does the generator sleep 0.01 s between files?
The script comments say it keeps the consumer's buffers from being overrun. The consumer answers each POST before processing the file, so without the pause the requests pile up.

#### Q: How did you run it?
In a GitHub Codespace with Docker-in-Docker. `scripts/codespace-setup.sh` builds the images, `scripts/run-test-stream.sh` runs a generator in `REPEAT` mode that sends A.java and B.java under new names, and `scripts/run-stream.sh` runs the full corpus. The corpus was installed into `qc-volume` with `scripts/install-corpus.sh` (163 589 Java files, 9.7 GB). During the long run, `scripts/sample-timers.py` saved `/timers.json` every minute to `measurements/samples.csv`, plus the full per-file data at 1 000 / 5 000 / 10 000 / 15 000 / 20 000 files (`measurements/timers-<N>.json`). `scripts/analyse-timers.py` turns those into the numbers below.

#### Q: How does `#consolidateClones` work?
A `reduce`. For each clone, `find` with `Clone.equals()` (same source file, start and end line) looks for an existing clone. If there is one, `addTarget()` appends the new clone's targets to it; otherwise the clone is pushed. The result is one clone per source range, with all the places it was found.

#### Q: How does `maybeExpandWith` decide two clones belong together?
`isNext()` checks that the last line of this clone equals the second-to-last line of the next clone. Consecutive chunks overlap by CHUNKSIZE − 1 lines, so the next chunk adds exactly one line. The source chunks are merged through a `Set`, which works because all chunks of a file share the same `SourceLine` objects.

## Implementation questions (master branch)

#### Q: Walk me through `#filterCloneCandidates`.
I build a `Map` from each chunk's content (its lines joined with newlines) to the chunks of the compared file with that content. Then each chunk of the new file needs one lookup instead of a comparison with every chunk. Each hit is still confirmed with `#chunkMatch()`, and becomes `new Clone(file.name, compareFile.name, chunk, match)`. It returns the new candidates instead of appending them to `file.instances`.

#### Q: What does that do to the complexity?
Per file pair it drops from c × m chunk comparisons to building the index (m) plus c lookups. But the index is rebuilt for every stored file, every time, so the cost per new file still grows linearly with the number of stored files, and the total is still quadratic. It only lowers the constant.

#### Q: Why not keep one global index of all chunks?
That is the right next step (the course's hashing and dictionary approach): one dictionary from chunk hash to locations, updated once per file. Then the cost per file depends only on its own size. I kept the per-file structure so it still fits the given `matchDetect()` design.

#### Q: Walk me through `#expandCloneCandidates`.
A `reduce` with an empty accumulator over the candidates of one compared file. For each clone, `find` looks for a clone in the accumulator that `maybeExpandWith(clone)` can extend. If one is found, it absorbs the clone; otherwise the clone is pushed as a new root. The candidates are in source-line order, so only forward expansion is needed.

#### Q: Why did you change `matchDetect()`?
The TODO allows it. Filtering and expanding now happen per compared file, and consolidation happens once at the end. This way a clone against file X is never extended with a clone against file Y just because the source lines continue.

#### Q: What did you change in `Clone.js`, and why?
The A/B test reported B 4-10 at A:27, which is wrong; it should be A:15. `isNext()` only checked the source lines, so a match with A's first constructor extended the clone that points at A's second constructor. Now `isNext()` also requires the same target file and that the target lines continue. The clone stores its `targetChunk` for that, and `maybeExpandWith()` merges the target chunks too.

#### Q: What is the A/B result now?
B.java lines 1-12 → A:24, 4-10 → A:15, 50-56 → A:41 and 60-73 → A:60, all correct. In the Codespace Docker test with `REPEAT_COUNT=3`, 6 files gave 26 clones at about 31 µs per line.

#### Q: Does storing `targetChunk` cost memory?
A little. The target `SourceLine` objects are already kept by `FileStorage`, so each clone only adds an array of references. All clones are still kept in memory, which is part of why the app eventually runs out of heap.

#### Q: What was wrong with `CHUNKSIZE`?
Environment variables are strings. With `CHUNKSIZE=5` set, `i + chunkSize` concatenates: for i = 1 it gives `"15"`, so `slice(1, "15")` makes a 14-line chunk instead of a 5-line one. `parseInt` fixes that. With no variable set it worked, because the fallback is the number 5, and the provided compose file does not set it.

#### Q: Why the changes in `fileReceiver`?
One formidable instance was shared by all requests, which can mix up concurrent uploads (a likely cause of the "race condition" in the FIXME). Now each request gets its own parser, parse errors are logged instead of crashing the app, and the temporary upload file is deleted afterwards, so `/tmp` does not fill up during a long run.

#### Q: Do these fixes change what you observe in the long run?
Somewhat, but not in the way I expected. There are no temp files piling up, and the clones are reported correctly. But the measured run was *slower* per file than `minimal` (about 150 ms vs 27 ms per file at 20 000 files), because the `Map` index is rebuilt for every stored file even when the new file has no chunks (see "How does this differ between the branches?"). The main trend is the same: time per file still grows with the number of stored files (measured on this branch: 27 µs per line at the start, 792 µs per line at 20 000 files). Memory also keeps growing, but at 21 461 files it was only 212 MB, so the growing CPU time was the first limit, not memory.

#### Q: Are there remaining accuracy limits?
- Clones within the same file are not found; a file is only compared with files stored earlier.
- `isFileProcessed()` always returns `false` (the FIXME), so the same file sent twice is stored twice and reported as a whole-file clone of itself.
- `#chunkMatch()` still does all CHUNKSIZE comparisons (no early exit), but it is only called on index hits.
- Only type 1 clones are found.
- The provided comment filter hides most code (see the next question).

#### Q: Why did 88% of the corpus files have no chunks?
Found in the measured runs: 18 790 of 21 461 files on this branch had 0 chunks (18 270 of 20 859 on `minimal`). `closeMultiLineComment = /^[\*\/]*\*+\//` (`CloneDetector.js:5`) is tested on the line *before* `trim()`, so an indented ` */`, which is how almost every Javadoc or licence header ends, never closes the comment, and every later line is blanked. Only files whose comments close at column 0, or that have no block comments, are really compared, so most clones in the corpus are missed. Fix: test the regex on the trimmed line, or allow leading whitespace (`/^\s*[\*\/]*\*+\//`). It is course code, identical on both branches; I documented it rather than changing it, so the two branches stay comparable.

## Timing statistics questions

The `/timers` page is the same on both branches. The numbers differ: in the measured runs `minimal` was 5-9× faster than this branch (see "How does this differ between the branches?").

#### Q: What does the `/timers` page show?
- A summary table for all files, the last 1000 and the last 100: average, median, 95th percentile and maximum total time, average match time, time per line, and files per second.
- Charts over all files: time per file (total and match), time per line, clones found so far, and heap used.
- The last 20 files with their lines and times. The page refreshes every 10 s, and `/timers.json` has the raw data.

#### Q: Where do the numbers come from?
`Timer` stores `process.hrtime.bigint()` nanoseconds in `file.timers`. The `total` timer covers the whole pipeline from preprocessing to storage; `match` covers `matchDetect()` and storing the clones. After each file, `TimingStatistics.record()` saves them in microseconds, together with the number of lines, chunks, clones so far and heap use.

#### Q: Why normalise per line, and how?
Files range from a few lines to thousands, so raw time per file mostly shows file size. Time per line removes that, so growth in time per line means the work grows with something other than the file itself, namely the stored data. The summary uses total time divided by total lines, so a few tiny files do not dominate the average.

#### Q: Why the last 100 and last 1000 windows?
The average over all files hides the trend, because early fast files pull it down. The recent windows show the current speed and can be compared with the all-time average.

#### Q: How do the charts stay fast with 100 000 files?
They average the records into at most 500 buckets before drawing.

#### Q: Doesn't storing all timing records cause the same memory problem?
Only slightly. One record is about a dozen numbers and a file name, so 100 000 files take a few tens of MB, compared with the file contents and chunks kept by `FileStorage`.

#### Q: What did you measure in the long run?
Full corpus run in the Codespace on 2 December 2026, master branch, stopped by hand after 31 minutes at 21 461 of 163 589 files (no stall or restart up to then). Averages over the 1 000 files before each mark (the first 100 at 100):

| Files processed | Elapsed | Avg time per file | Time per line | Heap used | Clones found |
| --- | --- | --- | --- | --- | --- |
| 100 | 0.3 min | 0.8 ms | 4 µs | 15 MB | 4 |
| 1 000 | 0.7 min | 5.3 ms | 27 µs | 27 MB | 14 |
| 5 000 | 2.9 min | 32 ms | 161 µs | 73 MB | 163 |
| 10 000 | 7.7 min | 77 ms | 387 µs | 119 MB | 582 |
| 15 000 | 15.8 min | 97 ms | 504 µs | 152 MB | 1 286 |
| 20 000 | 26.9 min | 152 ms | 792 µs | 196 MB | 2 267 |

Throughput fell from about 1 300 files per minute around 6 000 files to about 500 per minute near 20 000 files. The slowest single file had 2 739 lines and took 21.6 s.

#### Q: What trends did you see, and why?
- Time per file and per line grow roughly linearly with the number of processed files (about 30 times higher per line after 20 000 files), because each new file is compared with all stored files. A straight line through zero fits the time per line well.
- Spikes come from very large files, sent in random order (`sort -R` in the generator), and from garbage-collection pauses.
- Heap grows steadily, about 10 MB per 1 000 files, but at about 200 MB it was still far below Node's limit, so garbage collection had not taken over yet. Near the limit the curve would get steeper, and finally the app would stall or crash and restart (the charts reset).

#### Q: How long would the whole corpus take?
If the time per file keeps growing linearly (about 150 ms per file at 20 000 files), the remaining 143 000 files would take about 27 hours. At about 10 MB per 1 000 files the heap would reach roughly 1.6 GB by the end, so memory pressure and garbage collection would slow it further.

#### Q: How does this differ between the branches?
The shape is the same: both compare every new file with every stored file. In theory this branch should be cheaper per file pair (c + m instead of c × m × CHUNKSIZE). **Measured, `minimal` was 5-9× faster:**

| Last 1 000 files | minimal | master |
| --- | --- | --- |
| Time per line at 1 000 / 20 000 files | 3.0 / 134 µs | 27.1 / 792 µs |
| Time per file at 20 000 files | 26.8 ms | 151.7 ms |
| Slope (linear fit) | 1.6 ms per 1 000 files | 7.2 ms per 1 000 files |
| Time to reach 20 000 files | 13.5 min | 26.9 min |

The reason is that 88% of the files have no chunks (see the comment-regex question). For such a file, minimal's `file.chunks.map(...)` does nothing per stored file. This branch first builds a `Map` with a joined-string key for every chunk of every stored file, which costs O(m) even when there is nothing to look up. Building the index once (a global chunk index, updated as files arrive) would avoid both costs. The heap was lower on this branch (196 vs 421 MB at 20 000 files); that is not explained by the matching code (`heapUsed` includes uncollected garbage, and this branch deletes temp files and uses one parser per upload), so treat it as a rough figure. Both runs used a different random file order, so they processed different files; over 20 000 random files the averages are still comparable.

#### Q: What does the timer not measure?
Time a file spends waiting. The consumer answers the POST before processing, and processing blocks the event loop, so requests queue up without that delay showing in `total`.

## Written questions 1-3: short model answers

These include what was measured in the long run on this branch (see "What did you measure in the long run?").

#### 1. Can you process the entire Qualitas Corpus? If not, why does the consumer hang, and how would you fix it?
No. Everything is kept in memory: every file's contents and chunks in `FileStorage`, and every clone in `CloneStorage`. Each new file is also compared with every stored file. The heap fills, garbage collection slows everything to a crawl, and the app finally crashes and restarts. Fixes: keep files and clones in a database, store only chunk hashes with their locations, use a hash dictionary so a new file only looks up its own chunks, add back-pressure or a queue, and paginate the pages.
- *minimal (measured):* 20 000 files in 13.5 minutes; each new file then took about 27 ms and was still rising (about 6 hours for the rest), with 421 MB of heap growing about 22 KB per file, so the full corpus would approach the 4.1 GB heap limit.
- *master (measured):* still compared with every stored file. 20 000 of 163 589 files took 27 minutes, each new file then took about 150 ms and was still rising (about 27 hours for the rest), with only about 200 MB of heap. So CPU time hit first; memory would follow. It was slower than `minimal` because the `Map` index is rebuilt for every stored file, even for the 88% of files with no chunks.

#### 2. Comparing two chunks takes CHUNKSIZE line comparisons. How can you reduce that?
Hash each chunk once (for example MD5 of its lines) and compare one hash instead of CHUNKSIZE lines. Better, put the hashes in a dictionary from hash to locations: a new file then needs one lookup per chunk and no pairwise comparisons. A rolling hash computes consecutive chunk hashes cheaply, and an early exit in `#chunkMatch()` (missing on both branches) would be a cheap first step.
- *minimal:* name the missing early exit in `#chunkMatch()` as the quickest improvement.
- *master:* the `Map` index already does this per file pair, but it is rebuilt for every stored file, which made this branch slower in practice; the next step is one global dictionary built once.

#### 3. Do you see trends in the time per file as more files are processed? Why?
Yes. Time per file, and per line, rises roughly linearly with the number of processed files, because each file is matched against all earlier ones (quadratic in total). Measured: time per line went from 27 µs to 792 µs over the first 20 000 files, and average time per file from 5 ms (1 000 files) to 152 ms (20 000). Spikes come from large files (the slowest, 2 739 lines, took 21.6 s) and GC pauses. Near the heap limit it would get steeper from garbage-collection pressure; at about 200 MB that had not started. Expanding and consolidating clones is also quadratic in the number of clones per file.
- *minimal (measured):* same shape, lower slope: 1.6 ms more per file for every 1 000 stored files (0.6 ms at 1 000 files to 26.8 ms at 20 000).
- *master (measured):* steeper slope, 7.2 ms per 1 000 stored files, because of the per-pair `Map` build (see "How does this differ between the branches?"). In theory c + m per pair beats c × m × CHUNKSIZE, but most files have no chunks (c = 0), so minimal's loop is almost free while the `Map` build still costs O(m).

## Future improvements and tricky follow-ups

#### Q: What would you improve first?
In this order, each with its gain:
1. A global dictionary from chunk hash to locations, so the cost per file no longer depends on how many files are stored.
2. Files, chunks and clones in a database such as MongoDB, with an index on the chunk hash, so memory stays bounded and state survives restarts.
3. A queue with back-pressure or worker threads, so the generator cannot outrun the consumer and the web pages stay responsive.
4. Paginated web pages and incrementally updated statistics.
5. On `minimal`: the target-line check in `Clone.isNext()` and an early exit in `#chunkMatch()`.
6. On both branches: fix `closeMultiLineComment` to allow leading whitespace. Today 88% of the files lose all their code after the first Javadoc, which hides most clones. The fix also makes matching more expensive, because every file then has chunks.
7. On this branch: build the chunk index once (a global index updated as files arrive) instead of a `Map` per stored file per new file.

#### Q: What happens with CHUNKSIZE = 1, or a large CHUNKSIZE?
Smaller chunks find shorter clones but also many false positives, such as lone `}` or `return true;` lines. With CHUNKSIZE = 1, `isNext()` reads `sourceChunk[length - 2]`, which does not exist, so it throws. The `.catch` in `processFile` logs the error, so the app keeps running, but every file with a match fails. Larger chunks give fewer chunks to match but miss clones shorter than CHUNKSIZE.

#### Q: Why aren't clones inside the same file found?
A file is only compared with files stored before it, and it is stored after matching. To find them, compare a file's chunks with themselves, skipping overlapping positions.

#### Q: Does the order in which files arrive matter?
The clone is always reported on the later file, as the source, with the earlier file as the target. Which pairs are found does not depend on the order, but the timing curve does, because the generator sends files in random order.

#### Q: What about hash collisions?
With MD5 on chunks of a few lines, a collision is extremely unlikely. If it matters, confirm each hit by comparing the actual lines once.

#### Q: How would you find type 2 clones?
Normalise before chunking: replace identifiers and literals with placeholders (for example with a tokenizer), so code with renamed variables gives the same chunks.

#### Q: Why not just give Node more memory?
It postpones the crash but does not change the growth. Memory and comparisons still grow with every file, so a bigger corpus fails again.

#### Q: How would you scale it out to several machines?
Shard the chunk dictionary by hash range in a shared database, and let several stateless consumers take files from a queue. Each consumer looks up a file's chunk hashes and writes its own, with no shared in-memory state.

#### Q: How would you check accuracy beyond A.java and B.java?
Build test pairs with known clones (copies, copies with blank lines and comments, near-misses with one changed line), count false positives and missed clones, and compare with another detector, such as the course's `cljdetector`.

#### Q: What makes this a Big Data problem?
Volume (about 10 GB of corpus) and velocity (a continuous stream of files). An algorithm that compares each new item with all earlier items does not scale, and state that only lives in memory cannot grow without bound.
