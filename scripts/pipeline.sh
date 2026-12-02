#!/usr/bin/env bash
# Waits for Data/QualitasCorpus.zip to finish uploading, installs the corpus,
# starts the full stream and samples /timers.json into measurements/.
set -e
cd "$(dirname "$0")/.."
ZIP=Data/QualitasCorpus.zip
OUT=measurements
echo "[$(date +%T)] waiting for upload to finish"
EXPECTED=${EXPECTED:-3410242395}
while true; do
  size=$(stat -c%s "$ZIP" 2>/dev/null || echo 0)
  if [[ "$size" == "$EXPECTED" ]] && unzip -l "$ZIP" > /dev/null 2>&1; then break; fi
  sleep 30
done
echo "[$(date +%T)] upload complete: $size bytes"
docker compose -f stream-of-code-test.yaml down
bash scripts/install-corpus.sh "$ZIP"
df -h /workspaces
echo "[$(date +%T)] starting full stream"
docker compose -f stream-of-code.yaml up --build -d
echo "time,count,avgTotalUs,usPerLine,last100AvgTotalUs,last100UsPerLine,heapMB" > $OUT/samples.csv
done_marks=""
while true; do
  j=$(curl -s --max-time 30 localhost:8080/timers.json || true)
  if [[ -n "$j" ]]; then
    line=$(echo "$j" | python3 -c 'import sys,json;d=json.load(sys.stdin);a=d["all"];l=d["last100"];s=d["series"];h=s[-1]["heapMB"] if s else 0;print(f"{a[\"count\"]},{a[\"avgTotalUs\"]:.0f},{a[\"usPerLine\"]:.2f},{l[\"avgTotalUs\"]:.0f},{l[\"usPerLine\"]:.2f},{h:.1f}")' 2>/dev/null || true)
    if [[ -n "$line" ]]; then
      echo "$(date +%T),$line" >> $OUT/samples.csv
      count=${line%%,*}
      for m in 100 1000 5000 10000 20000 50000; do
        if (( count >= m )) && [[ " $done_marks " != *" $m "* ]]; then
          echo "$j" > $OUT/timers-$m.json; done_marks="$done_marks $m"
          echo "[$(date +%T)] milestone $m files: $line"
        fi
      done
    fi
  else
    echo "[$(date +%T)] consumer not responding"
  fi
  docker compose -f stream-of-code.yaml ps --format '{{.Service}} {{.State}}' | tr '\n' ' '; echo
  sleep 60
done
