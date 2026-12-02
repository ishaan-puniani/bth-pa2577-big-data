# Measured run of the submitted code (`minimal` branch)

Run on 2026-12-02, 20:52–21:07, in the GitHub Codespace (Docker-in-Docker), `bash scripts/run-stream.sh -d` (`stream-of-code.yaml`, `DELAY=0`, CHUNKSIZE 5). The generator sends A.java and B.java first, then the Qualitas Corpus (163 589 Java files) in random order (`sort -R`). `scripts/sample-timers.py` read `/timers.json` every minute; the run was stopped at 20 859 files after 14.4 minutes. The consumer code is exactly `origin/minimal`, which is the code in `CodeStreamConsumer.zip`.

Data: `measurements/minimal/` (`samples.csv` = one row per minute, `timers-<N>.json` = full per-file series at N files, `summary-final.txt` = output of `python3 scripts/analyse-timers.py`). The 15 000, 20 000 and final JSON files are over 5 MB and are not committed; `summary-final.txt` contains their figures.

## a) Milestones

Times are the average of the last 100 files before the milestone (time per line = their total time / their total lines). Elapsed time is counted from the first file.

| Files processed | Avg time per file (last 100) | Time per line | Heap used | Clones found |
| --- | --- | --- | --- | --- |
| 100 (0.7 min) | 0.4 ms | 1.9 µs | 12 MB | 4 |
| 1 000 (1.5 min) | 0.7 ms | 4.1 µs | 41 MB | 16 |
| 5 000 (3.7 min) | 4.1 ms | 22.6 µs | 113 MB | 173 |
| 10 000 (6.4 min) | 21.4 ms | 86.7 µs | 222 MB | 562 |
| 15 000 (9.5 min) | 10.1 ms | 52.1 µs | 324 MB | 1 007 |
| 20 000 (13.5 min) | 15.9 ms | 81.8 µs | 421 MB | 1 615 |
| 20 859 (14.4 min, stopped) | 37.1 ms | 185.1 µs | 444 MB | 1 742 |

The last-100 window is noisy, because one large file can dominate it. Over the last 1 000 files the average was 0.6 ms (3.0 µs/line) at 1 000 files, 7.0 ms (37 µs/line) at 5 000, 10.1 ms (53 µs/line) at 10 000 and 26.8 ms (134 µs/line) at 20 000.

- **Slowest file:** #20 719, `netbeans-6.9.1/.../css/parser/CssParser.java`, 3 780 lines, 15.6 s.
- **Trend:** a least-squares line through all 20 859 per-file times gives about −2.0 ms + 1.60 ms per 1 000 stored files, which predicts 31 ms per file at the end of the run.
- **Extrapolation to all 163 589 files:** continuing that line, the remaining ~142 700 files would need about **5.8 hours** of processing (the later files take up to about 260 ms each).
- **Memory:** the heap grew by about 22 KB per file. At that rate the full corpus would need about 3.5 GB, close to the consumer's V8 heap limit of 4 144 MB (Node 18.20.8), so garbage collection would slow down well before the end and the run would probably crash.
- **Stalls / restarts:** none. The file count never dropped, and `/timers.json` answered on every sample. Only the first sample (20:52:15) got a connection reset, while the consumer was still starting.
- **Consumer load:** processing took 305 s of the 867 s run (35%), so for most of this run the consumer waited for the generator (one `curl` plus a 0.01 s sleep per file) and was not the bottleneck. Master's run was busy 94% of the time.

### Compared with master's run

These are last-1 000-file windows (master: `measurements/` on `master`, 21 461 files, 19:38–20:09).

| | minimal | master | master / minimal |
| --- | --- | --- | --- |
| Time per line at 1 000 files | 3.0 µs | 27.1 µs | 9.0× |
| Time per line at 20 000 files | 133.8 µs | 791.6 µs | 5.9× |
| Time per file at 20 000 files | 26.8 ms | 151.7 ms | 5.7× |
| Slope (linear fit) | 1.6 ms per 1 000 files | 7.2 ms per 1 000 files | 4.5× |
| Elapsed time to 20 000 files | 13.5 min | 26.9 min | 2.0× |
| Heap at 20 000 files | 421 MB | 196 MB | 0.47× |
| Extrapolated remaining processing time | ~5.8 h | ~26 h | 4.5× |

**So `minimal` was 5–9× faster than `master`, not slower as the earlier answers expected.** The reason is a course bug that affects both branches:

- **The comment filter breaks most files.** `closeMultiLineComment = /^[\*\/]*\*+\//` (`CloneDetector.js:5`) is tested on the untrimmed line, so an indented ` */`, which is how almost every Javadoc or licence header ends, never closes the comment. Every line after the first such comment is blanked.
- **So most files have no chunks.** In both runs 87.6% of the files (18 270 of 20 859 here, 18 790 of 21 461 on master) had no chunks at all.
- **Minimal is cheap for such files.** For a file with 0 chunks, minimal's `file.chunks.map(...)` loops over nothing for each stored file, so the cost per stored file is a near-empty loop step.
- **Master is not.** It builds a `Map` with a joined-string key for every chunk of every stored file before it looks anything up, so it pays O(m) per stored file even when the new file has nothing to look up.

Master's per-pair cost of c + m is better in theory (c × m × CHUNKSIZE on minimal), but on this input c is almost always 0. A global chunk index, built once, would avoid both costs. The heap difference is not explained by the matching code. `heapUsed` also counts garbage that has not been collected yet, and minimal's upload handler differs (shared formidable instance, temp files not deleted), so the heap numbers are only a rough comparison. The files come in a different random order in each run, so the two runs process different files; over 20 000 random files the averages are still comparable.

## b) Answer 1, filled-in sentence

> In my run, after 20 000 files (about 13.5 minutes) each new file took about 27 ms (average of the last 1 000 files; 37 ms over the last 100 when I stopped at 20 859) and was still rising, with 421 MB of heap; at that rate the remaining files would take about 6 hours.

Optional follow-up sentence: *The heap grew by about 22 KB per file, so the full corpus would need about 3.5 GB of the 4.1 GB heap limit, and garbage collection would slow the consumer down long before the end.*

## c) Answer 3, observed trend

> Yes. The time per file grew roughly linearly with the number of files already stored: the average over the last 1 000 files rose from 0.6 ms at 1 000 files to 7.0 ms at 5 000, 10.1 ms at 10 000 and 26.8 ms at 20 000 (3 → 134 µs per line), about 1.6 ms more per 1 000 stored files, because every new file is compared with every stored file. On top of the trend there were spikes from single large files, up to 15.6 s for the 3 780-line CssParser.java.
