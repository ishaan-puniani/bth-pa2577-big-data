#!/usr/bin/env bash
# Builds the docker images and creates the corpus volume.
# Runs automatically when the Codespace is created; safe to re-run at any time.
set -e
cd "$(dirname "$0")/.."

echo "Waiting for the docker daemon..."
for i in $(seq 1 60); do
  docker info > /dev/null 2>&1 && break
  sleep 2
done
docker info > /dev/null

echo "Building images..."
docker build -t corpusgetter Containers/CorpusGetter
docker build -t csgenerator  Containers/CodeStreamGenerator
docker build -t csconsumer   Containers/CodeStreamConsumer

docker volume create qc-volume > /dev/null
echo ""
echo "Done. Images: corpusgetter, csgenerator, csconsumer. Volume: qc-volume."
echo "Quick test without the corpus : bash scripts/run-test-stream.sh"
echo "Install the Qualitas Corpus    : bash scripts/install-corpus.sh   (see README)"
