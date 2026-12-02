#!/usr/bin/env bash
#
# Arguments (may be combined):
#   TEST    first send test/A.java and test/B.java, then stream the corpus
#   REPEAT  only send test/A.java and test/B.java, over and over, with unique names
#           (run-1/A.java, run-1/B.java, run-2/A.java, ...). Does not need the corpus.
#           Set REPEAT_COUNT to stop after that many rounds (default: forever).
#
# Environment:
#   TARGET  where to POST the files (e.g. cs-consumer:3000)
#   DELAY   seconds between each file (default 0)
#   CORPUS  directory to stream .java files from
#           (default /QualitasCorpus/QualitasCorpus-20130901r/Systems)

CORPUS="${CORPUS:-/QualitasCorpus/QualitasCorpus-20130901r/Systems}"

createFileList() {
  echo "Creating initial list of files from $CORPUS ..."
  find "$CORPUS" -type f -name "*.java" | sort -R > ~/files.txt
  echo "Found $(wc -l < ~/files.txt) java files."
}

# sendFile <path on disk> [name to report to the consumer]
sendFile() {
  local path="$1"
  local name="${2:-$1}"
  # echo "Sending file" "$name" to "$TARGET"
  curl -s -F "name=$name" -F "data=@\"$path\"" "$TARGET"
  sleep 0.01  # A slight delay is necessary here to not overrun buffers in the consumer
}


if [[ "$DELAY" == "" ]]; then
 DELAY=0
fi

echo "Stream-of-Code generator."
echo "Delay (seconds) between each file is:" $DELAY
echo "files are sent to                   :" $TARGET

echo "Waiting 5 seconds to give consumer time to get started..."
sleep 5

if [[ " $* " == *" REPEAT "* ]]; then
  echo "Started with REPEAT argument, sending test files on repeat..."
  round=1
  while [[ -z "$REPEAT_COUNT" || $round -le $REPEAT_COUNT ]]; do
    sendFile ./test/A.java "/test/run-$round/A.java"
    sleep $DELAY
    sendFile ./test/B.java "/test/run-$round/B.java"
    sleep $DELAY
    round=$((round+1))
  done
  echo "Sent $((round-1)) rounds of test files. Exiting."
  exit 0
fi

if [[ " $* " == *" TEST "* ]]; then
  echo "Started with TEST argument, first sending test files..."
  sendFile ./test/A.java
  sendFile ./test/B.java
  echo "Sent test files. Sleeping before continuing..."
  sleep 10
fi

if [[ ! -d "$CORPUS" ]]; then
  echo "ERROR: $CORPUS does not exist. Is the qc-volume populated? (see README)"
  echo "       Use the REPEAT argument to test without the corpus."
  exit 1
fi

createFileList

while IFS= read -r LINE; do
  sendFile "$LINE"
  sleep $DELAY
done < ~/files.txt

echo "No more files to send. Exiting."
