#!/usr/bin/env python3
"""Samples the consumer's /timers.json every minute while the stream runs.
Appends a summary row to measurements/samples.csv and saves the full JSON
(per-file series up to 100 000 points) at each milestone file count and every
SNAPSHOT_MIN minutes (timers-t<min>.json). OUT_DIR selects the output folder
(default measurements/; the minimal-branch run used OUT_DIR=measurements/minimal)."""
import csv, json, os, subprocess, time, urllib.request
from datetime import datetime

OUT = os.environ.get('OUT_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'measurements')
os.makedirs(OUT, exist_ok=True)
SNAPSHOT_MIN = int(os.environ.get('SNAPSHOT_MIN', '10'))
MILESTONES = [100, 1000, 5000, 10000, 15000, 20000, 50000, 100000, 150000]
CSV = os.path.join(OUT, 'samples.csv')
FIELDS = ['time', 'count', 'avgTotalUs', 'usPerLine', 'last100AvgTotalUs', 'last100UsPerLine',
          'last1000AvgTotalUs', 'heapMB', 'clonesSoFar', 'consumerMem']

def get(url, timeout=60):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.read()

def mem():
    try:
        return subprocess.run(['docker', 'stats', '--no-stream', '--format', '{{.MemUsage}}',
                               'bth-pa2577-big-data-cs-consumer-1'], capture_output=True, text=True,
                              timeout=30).stdout.strip()
    except Exception:
        return ''

done = {int(f[7:-5]) for f in os.listdir(OUT) if f.startswith('timers-') and f.endswith('.json') and f[7:-5].isdigit()}
start, next_snap, last_count = time.time(), SNAPSHOT_MIN, 0
if not os.path.exists(CSV) or os.path.getsize(CSV) < 100:
    with open(CSV, 'w', newline='') as f:
        csv.writer(f).writerow(FIELDS)

while True:
    now = datetime.now().strftime('%H:%M:%S')
    try:
        d = json.loads(get('http://localhost:8080/timers.json?points=200'))
        a, l100, l1k, s = d['all'], d['last100'], d['last1000'], d['series']
        last = s[-1] if s else {}
        row = [now, a['count'], round(a['avgTotalUs']), round(a['usPerLine'], 2),
               round(l100['avgTotalUs']), round(l100['usPerLine'], 2), round(l1k['avgTotalUs']),
               round(last.get('heapMB', 0), 1), last.get('clonesSoFar', ''), mem()]
        with open(CSV, 'a', newline='') as f:
            csv.writer(f).writerow(row)
        print(now, dict(zip(FIELDS[1:], row[1:])), flush=True)
        if a['count'] < last_count:
            print(now, f"COUNT DROPPED {last_count} -> {a['count']}: consumer restarted", flush=True)
        last_count = a['count']
        if SNAPSHOT_MIN > 0 and (time.time() - start) / 60 >= next_snap:
            with open(os.path.join(OUT, f'timers-t{next_snap}.json'), 'wb') as f:
                f.write(get('http://localhost:8080/timers.json?points=100000', timeout=300))
            print(now, 'saved snapshot at', next_snap, 'min', flush=True)
            next_snap += SNAPSHOT_MIN
        for m in MILESTONES:
            if a['count'] >= m and m not in done:
                full = get('http://localhost:8080/timers.json?points=100000', timeout=300)
                with open(os.path.join(OUT, f'timers-{m}.json'), 'wb') as f:
                    f.write(full)
                done.add(m)
                print(now, 'saved milestone', m, flush=True)
    except Exception as e:
        print(now, 'consumer not responding:', e, flush=True)
    time.sleep(60)
