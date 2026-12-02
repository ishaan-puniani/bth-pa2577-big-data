#!/usr/bin/env python3
"""Summarises a saved /timers.json (full per-file series) at milestone file counts.
Usage: python3 scripts/analyse-timers.py measurements/timers-20000.json"""
import json, sys
s = json.load(open(sys.argv[1]))['series']
t0 = s[0]['timestamp']
def window(end, n=100):
    w = s[max(0, end - n):end]
    tot = sum(p['totalUs'] for p in w); lines = sum(p['lines'] for p in w)
    return tot / len(w) / 1000, tot / lines
print('files,avgMs_last100,usPerLine_last100,avgMs_last1000,usPerLine_last1000,heapMB,clones,elapsedMin')
for m in [100, 1000, 2000, 5000, 10000, 15000, 20000, len(s)]:
    if m > len(s): continue
    a100, l100 = window(m); a1k, l1k = window(m, 1000); p = s[m - 1]
    print(f"{m},{a100:.1f},{l100:.1f},{a1k:.1f},{l1k:.1f},{p['heapMB']:.0f},{p['clonesSoFar']},{(p['timestamp']-t0)/60000:.1f}")
print('\nbinned (500 files): bin_end,avgMs,usPerLine,heapMB')
for e in range(500, len(s) + 1, 500):
    w = s[e - 500:e]; tot = sum(p['totalUs'] for p in w)
    print(f"{e},{tot/500/1000:.1f},{tot/sum(p['lines'] for p in w):.1f},{w[-1]['heapMB']:.0f}")
big = max(s, key=lambda p: p['totalUs'])
print(f"\nslowest file: #{big['index']} {big['name']} {big['lines']} lines {big['totalUs']/1000:.0f} ms")
