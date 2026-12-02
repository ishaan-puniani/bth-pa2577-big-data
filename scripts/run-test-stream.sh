#!/usr/bin/env bash
# Runs the consumer + a generator that sends test/A.java and test/B.java on repeat.
# Does NOT need the Qualitas Corpus. Open the forwarded port 8080 (and /timers) to see results.
# Optional: DELAY=1 REPEAT_COUNT=50 bash scripts/run-test-stream.sh
cd "$(dirname "$0")/.."
docker compose -f stream-of-code-test.yaml up --build "$@"
