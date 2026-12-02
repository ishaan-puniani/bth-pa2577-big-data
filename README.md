# PA2577-build-something

PA2577 Big Data Analytics assignment: **Working with a Stream of Data** (Code Stream Clone Detector).
The task description is in [assignment2/task.md](assignment2/task.md), the background in [assignment2/background.md](assignment2/background.md).
The starting code comes from the course material (see [LICENSE](LICENSE)); this repository is meant to be used in **GitHub Codespaces**.

## What is implemented (`minimal` branch)

This branch contains only the assignment tasks plus the Codespaces setup. Compare with the untouched course code: `git diff original minimal`.

| Task | Where |
|------|-------|
| `#filterCloneCandidates`, `#expandCloneCandidates`, `#consolidateClones`, implemented as the TODO comments describe (`filter().map().flat()`, `reduce` + `find`) | [CloneDetector.js](Containers/CodeStreamConsumer/src/CloneDetector.js) |
| Timers of every file are stored | [TimingStatistics.js](Containers/CodeStreamConsumer/src/TimingStatistics.js) |
| New page **`/timers`**: averages/median/95th pct/max for all, last 1000 and last 100 files; time per line (normalised); files/s; charts of time per file, time per line, clones found and heap usage over time; auto-refresh. Raw data at **`/timers.json`** | [index.js](Containers/CodeStreamConsumer/src/index.js) |
| Generator `REPEAT` mode: sends `A.java` and `B.java` on repeat under unique names (no corpus needed), as suggested in the task | [generate-code-stream.sh](Containers/CodeStreamGenerator/generate-code-stream.sh) |

Codespaces only: the two Dockerfiles strip CRLF and set the exec bit on scripts (needed when files are committed from Windows).

Result for the test files (A.java first, then B.java), all in B.java:

| B.java lines | Found in A.java at line |
|---|---|
| 1-12 | 24 (second `Chunk` constructor) |
| 4-10 | 27 (see note) |
| 50-56 | 41 (getters) |
| 60-73 | 60 (`equals`) |

Note: B.java lines 4-10 are also identical to A.java lines 15-21 (body of the first constructor). The provided `Clone.isNext()` only checks that the *source* lines continue, so that match is merged into the 1-12 clone and the remaining root clone reports A:27. Checking that the target lines continue too would fix it (done on the `master` branch).

## Running it in a Codespace

1. On GitHub: **Code → Codespaces → Create codespace on master** (4-core is recommended; the consumer keeps everything in memory).
   On creation, `scripts/codespace-setup.sh` runs and builds the `corpusgetter`, `csgenerator` and `csconsumer` images and creates the `qc-volume` volume. Re-run it with `bash scripts/codespace-setup.sh` if needed.

2. **Quick test without the corpus** (A.java/B.java on repeat):
   ```bash
   bash scripts/run-test-stream.sh                    # 1 s between files
   DELAY=0 REPEAT_COUNT=500 bash scripts/run-test-stream.sh
   ```
   Open the **Ports** tab → port **8080** → globe icon. Add `/timers` to the URL for the statistics page.
   The consumer's `src` folder is bind-mounted and runs under nodemon, so editing the code in the Codespace restarts it automatically (state is lost on restart).

3. **Install the Qualitas Corpus** (once per Codespace). The SharePoint link needs a BTH login, so it cannot be downloaded from inside the Codespace:
   - Download the zip on your own computer.
   - Upload it to the Codespace, either by dragging it onto the `Data` folder in the VS Code Explorer, or from your computer with the GitHub CLI:
     `gh codespace cp -e ./<downloaded>.zip 'remote:/workspaces/bth-pa2577-big-data/Data/'`
   - Then, in the Codespace terminal:
     ```bash
     bash scripts/install-corpus.sh Data/<downloaded>.zip   # or no argument if the two .tar files are already in Data/
     rm Data/*.tar Data/*.zip                               # free disk space afterwards
     ```
   Check the free space with `df -h` first; if the Codespace runs out of disk, pick a larger machine type.
   Browse the corpus: `docker run -it --rm -v qc-volume:/QualitasCorpus --entrypoint bash corpusgetter`

4. **Run the full stream** (test files first, then the corpus in random order):
   ```bash
   bash scripts/run-stream.sh            # or: DELAY=1 bash scripts/run-stream.sh
   ```
   Let it run for a longer while and watch `/timers`. Stop with `Ctrl+C`, clean up with `docker compose -f stream-of-code.yaml down`.

## Things to observe during a long run

- **Processing time per file grows roughly linearly with the number of processed files**: every new file is compared to *all* previously stored files (`matchDetect` loops over `FileStorage.getAllFiles()`), so the total work grows quadratically. The "time / line" chart shows this independent of file size.
- **Heap usage grows continuously**: all files (contents + chunks) and all clones are kept in memory; eventually Node runs out of heap and nodemon restarts the app, which loses all state (visible as a reset on `/timers`).
- **The `/` page gets slow**, since it renders every clone and every file name.
- Remedies: an index from chunk hash to (file, line) so a new file is looked up instead of compared to every file (e.g. in MongoDB, as in the next part of the course), storing files and clones in a database instead of memory, paginating the web pages, and processing files in parallel workers.

## Repository layout

```
.devcontainer/          Codespaces configuration (Docker-in-Docker, Node 18, port 8080)
scripts/                setup, corpus install and run scripts
stream-of-code.yaml     generator + consumer with the corpus (qc-volume)
stream-of-code-test.yaml generator (REPEAT) + consumer, no corpus needed
Containers/             CorpusGetter, CodeStreamGenerator, CodeStreamConsumer (+ cljdetector for later parts)
Data/                   put the corpus tar files / zip here (git-ignored)
assignment2/            task description and background
Documentation/          course documentation
```
