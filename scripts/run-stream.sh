#!/usr/bin/env bash
# Runs the full stream-of-code (TEST files first, then the whole Qualitas Corpus).
# Requires the corpus in qc-volume (scripts/install-corpus.sh).
# Optional: DELAY=1 bash scripts/run-stream.sh
cd "$(dirname "$0")/.."
docker compose -f stream-of-code.yaml up --build "$@"
