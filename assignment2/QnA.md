# Assignment 2 Q&A: Code Stream Clone Detector (minimal branch)

Preparation for the written submission and the oral questions. This file is for the `minimal` branch; the other branch has its own version. Written answers in full: https://claude.ai/artifact/Fzq9HsaE71qsWwWvnB2QeH

## How to use this

The course material says to be prepared to answer questions about four things: your CloneDetector implementation, how accurately it finds clones, the timing statistics and what they imply, and possible future improvements. Every question below falls under one of these.

- Answers are written to be said aloud in about 30 seconds. Learn the point, not the wording.
- Before the session, run `bash scripts/run-test-stream.sh` on this branch and have `/` and `/timers` open (port 8080), so you can show results instead of describing them.
- Compare with the untouched course code: `git diff original <this branch> -- Containers/CodeStreamConsumer`.

## Be prepared to discuss

The course says: *Be prepared to answer questions about your implementation of the CloneDetector, your implementation's ability to accurately identify clones, timing statistics and what they may imply, and possible future improvements.* For each, the point to make and what to have on screen. The details are in the sections below.

| Topic | Be ready to say | Have open |
| --- | --- | --- |
| Your implementation of the CloneDetector | The pipeline: preprocess, chunk, filter, expand, consolidate, store. What `#filterCloneCandidates` (`filter().map().flat()` over all chunk pairs), `#expandCloneCandidates` and `#consolidateClones` do. `matchDetect()` and `Clone.js` are unchanged from the course code. | `CloneDetector.js` |
| Its ability to accurately identify clones | A then B gives four clones in B.java: 1-12 → A:24, 4-10 → A:27, 50-56 → A:41, 60-73 → A:60. Three are correct; 4-10 should be A:15, because `isNext()` only checks source lines (fixed on `master`). Other limits: only type 1 clones, no clones inside one file, nothing shorter than CHUNKSIZE (5) lines, a file sent twice is reported as a clone of itself. | `scripts/run-test-stream.sh` and the `/` page |
| Timing statistics and what they may imply | Time per file and per line grow with the number of stored files, because each new file is compared with every stored file (quadratic in total). Each file pair costs c × m × CHUNKSIZE line comparisons here, so the curve rises steeper than on `master`. Measured on `master`: 27 µs per line at the start, 792 µs at 20 000 files, CPU time the first limit. | `/timers` charts |
| Possible future improvements | First the cheap fixes: an early exit in `#chunkMatch()` and the target-line check in `Clone.isNext()`. Then, with the gain: a global chunk-hash dictionary, a database instead of memory, a queue with back-pressure, paginated pages. | "Future improvements" below |

Practise the follow-ups too: why a fix works, what it costs, and what still breaks at scale.

## Branch differences

`minimal` changes only what the TODOs ask for. `master` adds fixes for accuracy, speed and robustness. Know which column is yours.

| Part | minimal | master | Why master differs |
| --- | --- | --- | --- |
| `#filterCloneCandidates` | Every chunk compared with every chunk: `filter().map().flat()` | Chunks of the compared file indexed in a `Map` by content; each hit confirmed with `#chunkMatch()` | Fewer comparisons per file pair |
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
In a GitHub Codespace with Docker-in-Docker. `scripts/codespace-setup.sh` builds the images, `scripts/run-test-stream.sh` runs a generator in `REPEAT` mode that sends A.java and B.java under new names, and `scripts/run-stream.sh` runs the full corpus.

#### Q: How does `#consolidateClones` work?
A `reduce`. For each clone, `find` with `Clone.equals()` (same source file, start and end line) looks for an existing clone. If there is one, `addTarget()` appends the new clone's targets to it; otherwise the clone is pushed. The result is one clone per source range, with all the places it was found.

#### Q: How does `maybeExpandWith` decide two clones belong together?
`isNext()` checks that the last line of this clone equals the second-to-last line of the next clone. Consecutive chunks overlap by CHUNKSIZE − 1 lines, so the next chunk adds exactly one line. The source chunks are merged through a `Set`, which works because all chunks of a file share the same `SourceLine` objects.

## Implementation questions (minimal branch)

#### Q: Walk me through `#filterCloneCandidates`.
For each chunk of the new file, I `filter` the compared file's chunks with `#chunkMatch()`, then `map` each match to `new Clone(file.name, compareFile.name, chunk, match)`. That gives an array of arrays, which `flat()` turns into one list. It is appended to `file.instances`, because earlier stored files may already have added clones.

#### Q: Walk me through `#expandCloneCandidates`.
A `reduce` with an empty accumulator. For each clone, `find` looks for a clone in the accumulator that `maybeExpandWith(clone)` can extend. If one is found, it absorbs the clone; otherwise the clone is pushed as a new root. Because `file.instances` is in source-line order, only forward expansion is needed.

#### Q: Did you change `matchDetect()` or `Clone.js`?
No. `matchDetect()` loops over all stored files and calls filter, expand and consolidate for each, as given. `Clone.js` is the original.

#### Q: Does it find the clones in A.java and B.java correctly?
Mostly. Sending A then B gives four clones in B.java: lines 1-12 → A:24, 4-10 → A:27, 50-56 → A:41 and 60-73 → A:60. Three are correct. B lines 4-10 really match A lines 15-21 (the body of the first constructor), not line 27.

#### Q: Why is that one wrong?
B lines 4-8 match two places in A (lines 15 and 27). `isNext()` only checks the *source* lines, so the match with A:15 is used to extend the 1-12 clone, which actually points at A:24. The leftover match with A:27 starts a new root and keeps growing. The fix is to also require the *target* lines to continue (done on `master`).

#### Q: Are there other accuracy limits?
- Expansion runs on all of `file.instances`, so after the first stored file, a clone against file X can be extended with a clone against file Y if the source lines continue.
- Clones within the same file are not found; a file is only compared with files stored earlier.
- `isFileProcessed()` always returns `false` (the FIXME), so the same file sent twice is stored twice and reported as a whole-file clone of itself.
- Only type 1 clones are found.

#### Q: What is the complexity of your match detection?
For a new file with c chunks, compared with a stored file with m chunks: c × m chunk comparisons of up to CHUNKSIZE lines each. Repeated for every stored file, the cost per file grows linearly with the number of processed files, so the total grows quadratically. Expansion and consolidation use `find` inside `reduce`, which is quadratic in the number of clones in a file.

#### Q: Does `#chunkMatch()` stop at the first different line?
No. It sets `match = false` but keeps looping, so it always does CHUNKSIZE comparisons. A `break` (or `every()`) would make most comparisons stop after one line.

#### Q: Why didn't you fix those issues?
This branch deliberately keeps the provided code apart from the TODOs, so the behaviour asked about in the questions is the course's own. The fixes exist on the `master` branch (see the table above), and I can explain each one.

## Timing statistics questions

The `/timers` page is the same on both branches. The numbers you see differ, because master matches faster.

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

#### Q: What trends do you expect, and why?
- Time per file and per line grow roughly linearly with the number of processed files, because each new file is compared with all stored files.
- Spikes come from very large files and from garbage-collection pauses.
- Heap grows steadily; near the limit, garbage collection takes more and more time, the curve gets steeper, and finally the app stalls or crashes and restarts (the charts reset).

#### Q: How does this differ between the branches?
The shape is the same, because both compare against every stored file. On `minimal` each file pair costs c × m × CHUNKSIZE line comparisons, so the curve rises steeply early. On `master` each pair costs about c + m, so the slope is much lower. Even so, the measured run on `master` was limited by CPU time first: after 20 000 files each file took about 150 ms, with only about 200 MB of heap. `minimal` would hit that limit even sooner.

#### Q: What does the timer not measure?
Time a file spends waiting. The consumer answers the POST before processing, and processing blocks the event loop, so requests queue up without that delay showing in `total`.

## Written questions 1-3: short model answers

Replace the expected behaviour with what you saw in your long run.

#### 1. Can you process the entire Qualitas Corpus? If not, why does the consumer hang, and how would you fix it?
No. Everything is kept in memory: every file's contents and chunks in `FileStorage`, and every clone in `CloneStorage`. Each new file is also compared with every stored file. The heap fills, garbage collection slows everything to a crawl, and the app finally crashes and restarts. Fixes: keep files and clones in a database, store only chunk hashes with their locations, use a hash dictionary so a new file only looks up its own chunks, add back-pressure or a queue, and paginate the pages.
- *minimal:* CPU time grows steeply first; the app gets very slow well before memory runs out.
- *master:* matching is cheaper, but still against every stored file. Its measured run hit CPU time first (about 150 ms per file at 20 000 files, heap only about 200 MB); memory would follow.

#### 2. Comparing two chunks takes CHUNKSIZE line comparisons. How can you reduce that?
Hash each chunk once (for example MD5 of its lines) and compare one hash instead of CHUNKSIZE lines. Better, put the hashes in a dictionary from hash to locations: a new file then needs one lookup per chunk and no pairwise comparisons. A rolling hash computes consecutive chunk hashes cheaply, and an early exit in `#chunkMatch()` (missing on both branches) would be a cheap first step.
- *minimal:* name the missing early exit in `#chunkMatch()` as the quickest improvement.
- *master:* the `Map` index already does this per file pair; the next step is one global dictionary.

#### 3. Do you see trends in the time per file as more files are processed? Why?
Yes. Time per file, and per line, rises roughly linearly with the number of processed files, because each file is matched against all earlier ones (quadratic in total). It gets steeper near the end from garbage-collection pressure, with spikes from large files and GC pauses. Expanding and consolidating clones is also quadratic in the number of clones per file.
- *minimal:* steeper slope (c × m × CHUNKSIZE per file pair).
- *master:* lower slope (about c + m per file pair), same shape.

## Future improvements and tricky follow-ups

#### Q: What would you improve first?
In this order, each with its gain:
1. A global dictionary from chunk hash to locations, so the cost per file no longer depends on how many files are stored.
2. Files, chunks and clones in a database such as MongoDB, with an index on the chunk hash, so memory stays bounded and state survives restarts.
3. A queue with back-pressure or worker threads, so the generator cannot outrun the consumer and the web pages stay responsive.
4. Paginated web pages and incrementally updated statistics.
5. On `minimal`: the target-line check in `Clone.isNext()` and an early exit in `#chunkMatch()`.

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
