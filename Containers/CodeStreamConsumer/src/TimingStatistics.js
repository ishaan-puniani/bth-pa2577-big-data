// Keeps the timers of every processed file so that trends over time can be shown on /timers.
// Times are stored as Numbers in microseconds (Timer.js produces BigInt nanoseconds).
class TimingStatistics {
    static #myInstance = null;
    static getInstance() {
        TimingStatistics.#myInstance = TimingStatistics.#myInstance || new TimingStatistics();
        return TimingStatistics.#myInstance;
    }

    #myRecords = [];
    #myStartTime = Date.now();

    get records() { return this.#myRecords; }
    get numberOfRecords() { return this.#myRecords.length; }
    get startTime() { return this.#myStartTime; }

    // Call once a file is completely processed (after Timer.endTimer(file, 'total')).
    record(file, numberOfClones) {
        let timers = file.timers || {};
        let us = name => (undefined === timers[name]) ? 0 : Number(timers[name] / 1000n);
        let lines = file.contents ? file.contents.split('\n').length : 0;

        this.#myRecords.push({
            index: this.#myRecords.length + 1,     // n:th processed file
            name: file.name,
            lines: lines,
            chunks: file.chunks ? file.chunks.length : 0,
            totalUs: us('total'),
            matchUs: us('match'),
            totalUsPerLine: lines > 0 ? us('total') / lines : 0,
            matchUsPerLine: lines > 0 ? us('match') / lines : 0,
            clonesSoFar: numberOfClones,
            heapMB: process.memoryUsage().heapUsed / (1024 * 1024),
            timestamp: Date.now(),
        });
        return file;
    }

    // Summary statistics over the last `n` records (all records if n is undefined).
    summary(n) {
        let recs = (undefined === n) ? this.#myRecords : this.#myRecords.slice(-n);
        let count = recs.length;
        if (0 == count) { return { count: 0 }; }

        let avg = key => recs.reduce( (s, r) => s + r[key], 0 ) / count;
        let sorted = key => recs.map( r => r[key] ).sort( (a, b) => a - b );
        let pct = (key, p) => { let s = sorted(key); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
        let totalLines = recs.reduce( (s, r) => s + r.lines, 0 );
        let totalTime = recs.reduce( (s, r) => s + r.totalUs, 0 );
        let elapsedS = (recs[count - 1].timestamp - recs[0].timestamp) / 1000;

        return {
            count: count,
            avgTotalUs: avg('totalUs'),
            avgMatchUs: avg('matchUs'),
            medianTotalUs: pct('totalUs', 0.5),
            p95TotalUs: pct('totalUs', 0.95),
            maxTotalUs: Math.max(...recs.map( r => r.totalUs )),
            avgLines: totalLines / count,
            // Weighted: total time / total lines, so large files count more than tiny ones
            usPerLine: totalLines > 0 ? totalTime / totalLines : 0,
            filesPerSecond: elapsedS > 0 ? (count - 1) / elapsedS : 0,
        };
    }

    // Average the records into at most `maxPoints` buckets so the chart stays fast with 100k+ files.
    downsample(maxPoints = 500) {
        let recs = this.#myRecords;
        if (recs.length <= maxPoints) { return recs; }
        let bucketSize = Math.ceil(recs.length / maxPoints);
        let out = [];
        for (let i = 0; i < recs.length; i += bucketSize) {
            let bucket = recs.slice(i, i + bucketSize);
            let avg = key => bucket.reduce( (s, r) => s + r[key], 0 ) / bucket.length;
            out.push({
                index: bucket[bucket.length - 1].index,
                totalUs: avg('totalUs'),
                matchUs: avg('matchUs'),
                totalUsPerLine: avg('totalUsPerLine'),
                matchUsPerLine: avg('matchUsPerLine'),
                lines: avg('lines'),
                clonesSoFar: bucket[bucket.length - 1].clonesSoFar,
                heapMB: bucket[bucket.length - 1].heapMB,
            });
        }
        return out;
    }
}

module.exports = TimingStatistics;
