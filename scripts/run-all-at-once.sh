#!/usr/bin/env bash
# Runs cljDetector + MongoDB + MonitorTool (all-at-once.yaml).
# MonitorTool web page: forwarded port 8081. Samples/status log: ./monitor-data/
#
# Quick smoke test on the two test files (CHUNKSIZE 5 so their clones are found):
#   SOURCEDIR=/usr/src/app/test/data CHUNKSIZE=5 bash scripts/run-all-at-once.sh
# Medium run on one system of the corpus:
#   SOURCEDIR=/QualitasCorpus/QualitasCorpus-20130901r/Systems/eclipse_SDK bash scripts/run-all-at-once.sh
# Full corpus (hours; check the Codespace idle timeout first):
#   bash scripts/run-all-at-once.sh
#
# Query the database by hand in another terminal:
#   docker compose -f all-at-once.yaml exec dbstorage mongosh cloneDetector
cd "$(dirname "$0")/.."
mkdir -p monitor-data
docker compose -f all-at-once.yaml up --build "$@"
