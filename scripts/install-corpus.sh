#!/usr/bin/env bash
# Installs the Qualitas Corpus into the docker volume qc-volume.
#
# Usage:
#   bash scripts/install-corpus.sh [path/to/downloaded.zip]
#
# The corpus must be downloaded manually (the SharePoint link requires a BTH login)
# and uploaded to the Codespace, see README. Either give the path to the .zip, or
# put the two tar files QualitasCorpus-20130901r-pt1.tar and -pt2.tar in ./Data first.
#
# Unlike `qc-get.sh INSTALL`, the tar files are extracted straight from ./Data into the
# volume instead of first being copied, which saves ~the size of the tar files on disk.
set -e
cd "$(dirname "$0")/.."
DATA="$PWD/Data"

if [[ -n "$1" ]]; then
  echo "Unzipping $1 into $DATA ..."
  command -v unzip > /dev/null || (sudo apt-get update -qq && sudo apt-get install -y -qq unzip)
  unzip -o -j "$1" '*.tar' -d "$DATA"
fi

for part in pt1 pt2; do
  if [[ ! -f "$DATA/QualitasCorpus-20130901r-$part.tar" ]]; then
    echo "ERROR: $DATA/QualitasCorpus-20130901r-$part.tar not found."
    exit 1
  fi
done

echo "Disk space before install:"; df -h "$DATA" /var/lib/docker 2>/dev/null || df -h "$DATA"

docker image inspect corpusgetter > /dev/null 2>&1 || docker build -t corpusgetter Containers/CorpusGetter
docker volume create qc-volume > /dev/null
docker rm -f qc-getter > /dev/null 2>&1 || true

echo "Extracting and installing the corpus into qc-volume. This takes a while..."
docker run --rm --name qc-getter \
  -v qc-volume:/QualitasCorpus -v "$DATA":/Download \
  --entrypoint bash corpusgetter -c '
    set -e
    cd /QualitasCorpus && rm -rf ./*
    tar xf /Download/QualitasCorpus-20130901r-pt1.tar
    tar xf /Download/QualitasCorpus-20130901r-pt2.tar
    echo "Running install.pl (log: /Logs/install.log)..."
    yes | QualitasCorpus-20130901r/bin/install.pl > /Logs/install.log 2>&1 || (tail -20 /Logs/install.log; exit 1)
    echo "Number of Java files: $(find QualitasCorpus-20130901r/Systems -type f -name "*.java" | wc -l)"
    du -hs QualitasCorpus-20130901r'

echo ""
echo "Corpus installed in qc-volume."
echo "You can now delete the tar files to free disk space:  rm $DATA/*.tar"
echo "Browse the corpus with: docker run -it --rm -v qc-volume:/QualitasCorpus --entrypoint bash corpusgetter"
echo "Run the stream with   : bash scripts/run-stream.sh"
