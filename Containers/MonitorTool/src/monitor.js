// MonitorTool: monitors the cljDetector database from a separate container.
//
// - Every SAMPLE_INTERVAL seconds: counts the documents in files, chunks, candidates, clones
//   and computes, per interval, how many units were created and the time per unit.
// - Follows new documents in the statusUpdates collection (written by cljdetector.core/ts-println).
// - Analyses whether the time per unit increases or decreases with the number of already
//   processed units, and whether a linear or an exponential model fits better.
// - Prints a line per sample to the terminal, appends samples to DATA_DIR/samples.csv and
//   status updates to DATA_DIR/status.log, and serves a web page with tables and charts.

const express = require('express');
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const { analyse } = require('./stats');

const DBHOST = process.env.DBHOST || 'localhost';
const DBNAME = process.env.DBNAME || 'cloneDetector';
const INTERVAL_S = Number(process.env.SAMPLE_INTERVAL || 10);
const DATA_DIR = process.env.DATA_DIR || '/data';
const PORT = Number(process.env.PORT || 3000);
const COLLECTIONS = ['files', 'chunks', 'candidates', 'clones'];

// Series analysed for "time per unit". Candidates are created in one $out step and then
// consumed (removed) one by one during expansion, so consumption is tracked as its own series.
const SERIES = [
    { key: 'files',      sign: +1, label: 'files stored' },
    { key: 'chunks',     sign: +1, label: 'chunks stored' },
    { key: 'candidates', sign: +1, label: 'candidates created' },
    { key: 'candidates', sign: -1, label: 'candidates consumed (expansion)' },
    { key: 'clones',     sign: +1, label: 'clones stored' },
];

const samples = [];   // {index, time, phase, counts, deltas, msPerUnit}
const updates = [];   // {timestamp, message, time}
let lastUpdateId = null;
let db = null;
let cloneStats = null; // {clones, avgInstances, avgLines, time} - refreshed every CLONE_STATS_EVERY samples
const CLONE_STATS_EVERY = Number(process.env.CLONE_STATS_EVERY || 6);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Output files
// --------------------
let dataDirOk = false;
try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.accessSync(DATA_DIR, fs.constants.W_OK);
    dataDirOk = true;
} catch (e) {
    console.log('Note: cannot write to', DATA_DIR, '- samples are kept in memory only.');
}

function appendLine(file, line) {
    if (!dataDirOk) return;
    try { fs.appendFileSync(path.join(DATA_DIR, file), line + '\n'); } catch (e) { /* ignore */ }
}

function csvField(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const CSV_FILE = 'samples.csv';
if (dataDirOk && !fs.existsSync(path.join(DATA_DIR, CSV_FILE))) {
    appendLine(CSV_FILE, ['time', 'phase', ...COLLECTIONS,
                          ...COLLECTIONS.map(c => 'delta_' + c),
                          ...COLLECTIONS.map(c => 'ms_per_' + c)].join(','));
}

// Database
// --------------------
async function connect() {
    const url = `mongodb://${DBHOST}:27017`;
    for (;;) {
        const client = new MongoClient(url, { serverSelectionTimeoutMS: 5000 });
        try {
            await client.connect();
            console.log('Connected to MongoDB at', url, 'database', DBNAME);
            return client.db(DBNAME);
        } catch (e) {
            console.log('Waiting for MongoDB at', url, '...');
            try { await client.close(); } catch (_) { /* ignore */ }
            await sleep(5000);
        }
    }
}

function currentPhase() {
    return updates.length ? updates[updates.length - 1].message : '(no status updates yet)';
}

async function pollStatusUpdates() {
    const query = lastUpdateId ? { _id: { $gt: lastUpdateId } } : {};
    const docs = await db.collection('statusUpdates').find(query).sort({ _id: 1 }).toArray();
    for (const d of docs) {
        lastUpdateId = d._id;
        const u = {
            timestamp: d.timestamp,
            message: d.message,
            time: d.time ? new Date(d.time) : d._id.getTimestamp(),
        };
        updates.push(u);
        console.log(`[status] ${u.timestamp} ${u.message}`);
        appendLine('status.log', `${u.timestamp}\t${u.message}`);
    }
}

async function takeSample() {
    const counts = {};
    for (const c of COLLECTIONS) {
        // estimatedDocumentCount reads collection metadata: cheap even with 18 million chunks
        counts[c] = await db.collection(c).estimatedDocumentCount();
    }
    const now = Date.now();
    const prev = samples[samples.length - 1];
    const s = { index: samples.length + 1, time: now, phase: currentPhase(), counts, deltas: {}, msPerUnit: {} };

    if (prev) {
        const dt = now - prev.time;
        for (const c of COLLECTIONS) {
            const d = counts[c] - prev.counts[c];
            s.deltas[c] = d;
            s.msPerUnit[c] = d !== 0 ? dt / Math.abs(d) : null;
        }
    }
    samples.push(s);

    appendLine(CSV_FILE, [new Date(now).toISOString(), csvField(s.phase),
                          ...COLLECTIONS.map(c => counts[c]),
                          ...COLLECTIONS.map(c => s.deltas[c] ?? ''),
                          ...COLLECTIONS.map(c => s.msPerUnit[c] == null ? '' : s.msPerUnit[c].toFixed(4))].join(','));

    const parts = COLLECTIONS.map(c => {
        const d = s.deltas[c];
        if (!d) return `${c} ${counts[c]}`;
        return `${c} ${counts[c]} (${d > 0 ? '+' : ''}${d}, ${s.msPerUnit[c].toFixed(3)} ms/unit)`;
    });
    console.log(`[${new Date(now).toISOString()}] ${s.phase} | ${parts.join(' | ')}`);

    if (counts.clones > 0 && (s.index % CLONE_STATS_EVERY === 1 || !cloneStats)) {
        await refreshCloneStats();
    }
}

// Average clone size (lines of the first instance) and average number of instances per clone.
async function refreshCloneStats() {
    const res = await db.collection('clones').aggregate([
        { $project: { n: { $size: { $ifNull: ['$instances', []] } },
                      first: { $arrayElemAt: ['$instances', 0] } } },
        { $group: { _id: null, clones: { $sum: 1 }, avgInstances: { $avg: '$n' },
                    avgLines: { $avg: { $add: [{ $subtract: ['$first.endLine', '$first.startLine'] }, 1] } } } },
    ]).toArray();
    if (res.length) {
        cloneStats = { clones: res[0].clones, avgInstances: res[0].avgInstances, avgLines: res[0].avgLines, time: Date.now() };
    }
}

// Derived statistics for progress prediction (submission questions on clone size and chunks per file).
function derivedStats() {
    const last = samples[samples.length - 1];
    if (!last) return {};
    const c = last.counts;
    const peakCandidates = samples.reduce((m, s) => Math.max(m, s.counts.candidates), 0);
    const consumed = peakCandidates - c.candidates;

    // Expansion speed over the last (up to) 30 samples
    const recent = samples.slice(-30);
    const first = recent[0];
    const dtS = (last.time - first.time) / 1000;
    const consumedRate = dtS > 0 ? (first.counts.candidates - c.candidates) / dtS : null;

    return {
        chunksPerFile: c.files > 0 ? c.chunks / c.files : null,
        peakCandidates,
        candidatesConsumed: consumed,
        candidatesPerClone: c.clones > 0 ? consumed / c.clones : null,
        expansionProgress: peakCandidates > 0 ? consumed / peakCandidates : null,
        candidatesConsumedPerSecond: consumedRate,
        expansionEtaS: consumedRate > 0 ? c.candidates / consumedRate : null,
        cloneStats,
    };
}

// Statistics
// --------------------
// Points {x: units processed so far, y: ms per unit} for one series.
// For consumed candidates, x = number of candidates removed so far (peak count - current count).
function seriesPoints(series) {
    const peak = samples.reduce((m, s) => Math.max(m, s.counts[series.key]), 0);
    return samples
        .filter(s => s.deltas[series.key] && Math.sign(s.deltas[series.key]) === series.sign)
        .map(s => ({ x: series.sign > 0 ? s.counts[series.key] : peak - s.counts[series.key],
                     y: s.msPerUnit[series.key],
                     time: s.time }));
}

function allStats() {
    return SERIES.map(series => ({ label: series.label, key: series.key, sign: series.sign,
                                   analysis: analyse(seriesPoints(series)) }));
}

function stepDurations() {
    const out = [];
    for (let i = 0; i < updates.length; i++) {
        const next = updates[i + 1];
        out.push({ timestamp: updates[i].timestamp, message: updates[i].message,
                   durationS: next ? (next.time - updates[i].time) / 1000 : null });
    }
    return out;
}

// Web page
// --------------------
function esc(s) {
    return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function fmtNum(v, digits = 3) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '-';
    if (Math.abs(v) >= 1000) return v.toFixed(0);
    return v.toPrecision(digits);
}

function fmtDuration(s) {
    if (s === null || s === undefined) return 'running';
    if (s < 60) return s.toFixed(1) + ' s';
    if (s < 3600) return (s / 60).toFixed(1) + ' min';
    return (s / 3600).toFixed(2) + ' h';
}

function downsample(points, max = 400) {
    if (points.length <= max) return points;
    const size = Math.ceil(points.length / max), out = [];
    for (let i = 0; i < points.length; i += size) {
        const b = points.slice(i, i + size);
        out.push({ x: b[b.length - 1].x, y: b.reduce((s, p) => s + p.y, 0) / b.length });
    }
    return out;
}

// Dependency-free SVG line chart. points: [{x, y}] sorted by x.
function lineChart(title, points, xLabel, yLabel, color) {
    const W = 900, H = 240, L = 80, R = 20, T = 30, B = 40;
    if (points.length < 2) return `<p><em>${esc(title)}: not enough data yet.</em></p>`;
    points = downsample(points);
    const xMin = Math.min(...points.map(p => p.x)), xMax = Math.max(...points.map(p => p.x));
    const yMax = Math.max(...points.map(p => p.y)) || 1;
    const x = v => L + (W - L - R) * (v - xMin) / Math.max(1e-9, xMax - xMin);
    const y = v => H - B - (H - T - B) * v / yMax;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px">`;
    svg += `<text x="${L}" y="18" font-weight="bold">${esc(title)}</text>`;
    for (let i = 0; i <= 4; i++) {
        const v = yMax * i / 4;
        svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#ddd"/>`;
        svg += `<text x="${L - 5}" y="${y(v) + 4}" text-anchor="end" font-size="11">${fmtNum(v)}</text>`;
    }
    svg += `<text x="${L}" y="${H - 22}" font-size="11">${fmtNum(xMin)}</text>`;
    svg += `<text x="${W - R}" y="${H - 22}" font-size="11" text-anchor="end">${fmtNum(xMax)}</text>`;
    svg += `<text x="${(L + W - R) / 2}" y="${H - 6}" font-size="11" text-anchor="middle">${esc(xLabel)}</text>`;
    svg += `<text x="12" y="${(T + H - B) / 2}" font-size="11" transform="rotate(-90 12 ${(T + H - B) / 2})" text-anchor="middle">${esc(yLabel)}</text>`;
    svg += `<polyline fill="none" stroke="${color}" stroke-width="1.5" points="${points.map(p => x(p.x).toFixed(1) + ',' + y(p.y).toFixed(1)).join(' ')}"/>`;
    return svg + '</svg>';
}

const COLORS = ['#1f77b4', '#ff7f0e', '#2ca02c', '#9467bd', '#d62728'];

function renderPage(req) {
    const refresh = Number(req.query.refresh ?? 10);
    const last = samples[samples.length - 1];
    const t0 = samples.length ? samples[0].time : Date.now();
    let page = '<!doctype html><html><head><meta charset="utf-8"><title>MonitorTool</title>';
    if (refresh > 0) page += `<meta http-equiv="refresh" content="${refresh}">`;
    page += '<style>body{font-family:sans-serif;margin:20px;max-width:960px}table{border-collapse:collapse;margin-bottom:12px}' +
        'td,th{border:1px solid #ccc;padding:4px 8px;text-align:right}td:first-child,th:first-child{text-align:left}' +
        '.msg{text-align:left}</style></head><body>';
    page += '<h1>MonitorTool: cljDetector</h1>';
    page += `<p>Database <code>${esc(DBNAME)}</code> on <code>${esc(DBHOST)}</code>, sampled every ${INTERVAL_S} s. ` +
        `${samples.length} samples. <a href="/api/samples">samples JSON</a> | <a href="/api/stats">stats JSON</a> | ` +
        (refresh > 0 ? `auto-refresh ${refresh} s (<a href="/?refresh=0">stop</a>)` : '<a href="/?refresh=10">auto-refresh</a>') + '</p>';
    page += `<p><b>Current step:</b> ${esc(currentPhase())}</p>`;

    // Current counts
    page += '<h2>Current counts</h2><table><tr><th>Collection</th><th>Count</th><th>Change last interval</th><th>Units / s</th><th>ms / unit</th></tr>';
    for (const c of COLLECTIONS) {
        const d = last ? last.deltas[c] : undefined;
        const prev = samples[samples.length - 2];
        const dt = last && prev ? (last.time - prev.time) / 1000 : null;
        page += `<tr><td>${c}</td><td>${last ? last.counts[c] : '-'}</td><td>${d ?? '-'}</td>` +
            `<td>${d && dt ? fmtNum(Math.abs(d) / dt) : '-'}</td><td>${last && last.msPerUnit[c] != null ? fmtNum(last.msPerUnit[c]) : '-'}</td></tr>`;
    }
    page += '</table>';

    // Derived statistics / progress prediction
    const d = derivedStats();
    const pct = v => v == null ? '-' : (v * 100).toFixed(1) + '%';
    page += '<h2>Derived statistics and progress</h2><table><tr><th>Measure</th><th>Value</th><th>Use</th></tr>';
    page += `<tr><td>Chunks per file</td><td>${fmtNum(d.chunksPerFile)}</td><td class="msg">files are stored before chunks, so files &times; chunks per file (from an earlier run) predicts the number of chunks</td></tr>`;
    page += `<tr><td>Average clone size (lines, first instance)</td><td>${d.cloneStats ? fmtNum(d.cloneStats.avgLines) : '-'}</td><td class="msg">larger clones consume more candidates each</td></tr>`;
    page += `<tr><td>Average instances per clone</td><td>${d.cloneStats ? fmtNum(d.cloneStats.avgInstances) : '-'}</td><td class="msg"></td></tr>`;
    page += `<tr><td>Candidates consumed per clone</td><td>${fmtNum(d.candidatesPerClone)}</td><td class="msg">remaining candidates / this = expected number of remaining clones</td></tr>`;
    page += `<tr><td>Expansion progress</td><td>${pct(d.expansionProgress)}</td><td class="msg">candidates consumed / peak candidates (${d.peakCandidates ?? '-'})</td></tr>`;
    page += `<tr><td>Candidates consumed per second (recent)</td><td>${fmtNum(d.candidatesConsumedPerSecond)}</td><td class="msg"></td></tr>`;
    page += `<tr><td>Estimated time left for expansion</td><td>${d.expansionEtaS != null ? fmtDuration(d.expansionEtaS) : '-'}</td><td class="msg">remaining candidates / recent rate</td></tr>`;
    page += '</table>';

    // Trend analysis
    page += '<h2>Time per unit vs. number of processed units</h2>';
    page += '<p><small>Per sampling interval: ms per new unit, plotted against the number of units so far. ' +
        'Trend = relative change of the linear fit over the observed range (&gt;10% = increasing). ' +
        'Shape = exponential if its R&sup2; beats the linear R&sup2; by more than 0.05.</small></p>';
    page += '<table><tr><th>Series</th><th>Intervals</th><th>Mean ms/unit</th><th>Slope (ms/unit per unit)</th><th>R&sup2; linear</th><th>R&sup2; exponential</th><th>Change over range</th><th>Trend</th><th>Shape</th></tr>';
    for (const st of allStats()) {
        const a = st.analysis;
        page += a
            ? `<tr><td>${esc(st.label)}</td><td>${a.n}</td><td>${fmtNum(a.meanMsPerUnit)}</td><td>${a.slopeMsPerUnitPerUnit.toExponential(2)}</td>` +
              `<td>${a.r2Linear.toFixed(2)}</td><td>${a.r2Exp.toFixed(2)}</td><td>${(a.relChange * 100).toFixed(0)}%</td><td>${a.trend}</td><td>${a.shape}</td></tr>`
            : `<tr><td>${esc(st.label)}</td><td colspan="8">not enough data yet (needs 3 intervals with changes)</td></tr>`;
    }
    page += '</table>';

    SERIES.forEach((series, i) => {
        const pts = seriesPoints(series).sort((a, b) => a.x - b.x);
        page += lineChart(`ms per unit: ${series.label}`, pts, 'units processed so far', 'ms / unit', COLORS[i]);
    });

    // Counts over time
    page += '<h2>Counts over time</h2>';
    COLLECTIONS.forEach((c, i) => {
        const pts = samples.map(s => ({ x: (s.time - t0) / 60000, y: s.counts[c] }));
        page += lineChart(`${c} in database`, pts, 'minutes since monitor start', 'count', COLORS[i]);
    });

    // Status updates
    page += '<h2>Status updates (step durations)</h2><table><tr><th>Timestamp</th><th>Message</th><th>Duration until next</th></tr>';
    for (const u of stepDurations().slice(-40).reverse()) {
        page += `<tr><td>${esc(u.timestamp)}</td><td class="msg">${esc(u.message)}</td><td>${fmtDuration(u.durationS)}</td></tr>`;
    }
    page += '</table></body></html>';
    return page;
}

// Main
// --------------------
async function main() {
    db = await connect();

    const app = express();
    app.get('/', (req, res) => res.send(renderPage(req)));
    app.get('/api/samples', (req, res) => res.json(samples));
    app.get('/api/updates', (req, res) => res.json(updates));
    app.get('/api/stats', (req, res) => res.json({ series: allStats(), derived: derivedStats(), steps: stepDurations() }));
    app.listen(PORT, () => console.log('MonitorTool web page on port', PORT));

    for (;;) {
        try {
            await pollStatusUpdates();
            await takeSample();
        } catch (e) {
            console.log('Sampling failed:', e.message);
        }
        await sleep(INTERVAL_S * 1000);
    }
}

main();
