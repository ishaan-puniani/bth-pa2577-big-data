const express = require('express');
const formidable = require('formidable');
const fs = require('fs/promises');
const app = express();
const PORT = 3000;

const Timer = require('./Timer');
const CloneDetector = require('./CloneDetector');
const CloneStorage = require('./CloneStorage');
const FileStorage = require('./FileStorage');
const TimingStatistics = require('./TimingStatistics');


// Express and Formidable stuff to receice a file for further processing
// --------------------
app.post('/', fileReceiver );
function fileReceiver(req, res, next) {
    // One parser per request: a single shared formidable instance mixes up concurrent uploads.
    const form = formidable({multiples:false});
    form.parse(req, (err, fields, files) => {
        if (err || !files || !files.data) {
            console.log('Could not parse upload:', err || 'no file in field "data"');
            return;
        }
        fs.readFile(files.data.filepath, { encoding: 'utf8' })
            .then( data => processFile(fields.name, data) )
            .then( () => fs.unlink(files.data.filepath) ) // don't fill /tmp with uploads
            .catch( console.log );
    });
    return res.end('');
}

app.get('/', viewClones );
app.get('/timers', viewTimers );
app.get('/timers.json', (req, res) => {
    let stats = TimingStatistics.getInstance();
    res.json({ all: stats.summary(), last100: stats.summary(100), last1000: stats.summary(1000),
               series: stats.downsample(Number(req.query.points) || 500) });
});

const server = app.listen(PORT, () => { console.log('Listening for files on port', PORT); });


// Page generation for viewing current progress
// --------------------
function getStatistics() {
    let cloneStore = CloneStorage.getInstance();
    let fileStore = FileStorage.getInstance();
    let output = 'Processed ' + fileStore.numberOfFiles + ' files containing ' + cloneStore.numberOfClones + ' clones.'
    return output;
}

function lastFileTimersHTML() {
    if (!lastFile) return '';
    output = '<p>Timers for last file processed:</p>\n<ul>\n'
    let timers = Timer.getTimers(lastFile);
    for (t in timers) {
        output += '<li>' + t + ': ' + (timers[t] / (1000n)) + ' µs\n'
    }
    output += '</ul>\n';
    return output;
}

function listClonesHTML() {
    let cloneStore = CloneStorage.getInstance();
    let output = '';

    cloneStore.clones.forEach( clone => {
        output += '<hr>\n';
        output += '<h2>Source File: ' + clone.sourceName + '</h2>\n';
        output += '<p>Starting at line: ' + clone.sourceStart + ' , ending at line: ' + clone.sourceEnd + '</p>\n';
        output += '<ul>';
        clone.targets.forEach( target => {
            output += '<li>Found in ' + target.name + ' starting at line ' + target.startLine + '\n';            
        });
        output += '</ul>\n'
        output += '<h3>Contents:</h3>\n<pre><code>\n';
        output += clone.originalCode;
        output += '</code></pre>\n';
    });

    return output;
}

function listProcessedFilesHTML() {
    let fs = FileStorage.getInstance();
    let output = '<HR>\n<H2>Processed Files</H2>\n'
    output += fs.filenames.reduce( (out, name) => {
        out += '<li>' + name + '\n';
        return out;
    }, '<ul>\n');
    output += '</ul>\n';
    return output;
}

function viewClones(req, res, next) {
    let page='<HTML><HEAD><TITLE>CodeStream Clone Detector</TITLE></HEAD>\n';
    page += '<BODY><H1>CodeStream Clone Detector</H1>\n';
    page += '<P>' + getStatistics() + ' <a href="/timers">Detailed timing statistics &raquo;</a></P>\n';
    page += lastFileTimersHTML() + '\n';
    page += listClonesHTML() + '\n';
    page += listProcessedFilesHTML() + '\n';
    page += '</BODY></HTML>';
    res.send(page);
}

// Timing statistics page (/timers)
// --------------------
function fmtUs(us) {
    if (undefined === us || isNaN(us)) return '-';
    if (us >= 1e6) return (us / 1e6).toFixed(2) + ' s';
    if (us >= 1e3) return (us / 1e3).toFixed(2) + ' ms';
    return us.toFixed(1) + ' µs';
}

function escapeHTML(s) {
    return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]));
}

// Minimal dependency-free SVG line chart. series = [{label, color, key}], points = array of records.
function svgLineChart(title, points, series, yFormat) {
    const W = 900, H = 260, L = 70, R = 20, T = 30, B = 35;
    if (points.length < 2) return '<p><em>' + title + ': not enough data yet.</em></p>';

    let xMax = points[points.length - 1].index, xMin = points[0].index;
    let yMax = Math.max(...series.map( s => Math.max(...points.map( p => p[s.key] )) )) || 1;
    let x = v => L + (W - L - R) * (v - xMin) / Math.max(1, xMax - xMin);
    let y = v => H - B - (H - T - B) * v / yMax;

    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:' + W + 'px">\n';
    svg += '<text x="' + L + '" y="18" font-weight="bold">' + escapeHTML(title) + '</text>\n';
    for (let i = 0; i <= 4; i++) {           // horizontal grid + y labels
        let v = yMax * i / 4;
        svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#ddd"/>';
        svg += '<text x="' + (L - 5) + '" y="' + (y(v) + 4) + '" text-anchor="end" font-size="11">' + yFormat(v) + '</text>\n';
    }
    svg += '<text x="' + L + '" y="' + (H - 8) + '" font-size="11">file #' + xMin + '</text>';
    svg += '<text x="' + (W - R) + '" y="' + (H - 8) + '" font-size="11" text-anchor="end">file #' + xMax + '</text>\n';
    series.forEach( (s, i) => {
        let pts = points.map( p => x(p.index).toFixed(1) + ',' + y(p[s.key]).toFixed(1) ).join(' ');
        svg += '<polyline fill="none" stroke="' + s.color + '" stroke-width="1.5" points="' + pts + '"/>\n';
        svg += '<text x="' + (L + 250 + i * 170) + '" y="18" font-size="12" fill="' + s.color + '">&#9632; ' + s.label + '</text>\n';
    });
    return svg + '</svg>\n';
}

function summaryRowHTML(label, s) {
    if (!s.count) return '<tr><td>' + label + '</td><td colspan="8">no data</td></tr>\n';
    return '<tr><td>' + label + '</td><td>' + s.count + '</td><td>' + fmtUs(s.avgTotalUs) + '</td><td>' +
        fmtUs(s.medianTotalUs) + '</td><td>' + fmtUs(s.p95TotalUs) + '</td><td>' + fmtUs(s.maxTotalUs) + '</td><td>' +
        fmtUs(s.avgMatchUs) + '</td><td>' + s.usPerLine.toFixed(2) + ' µs</td><td>' + s.filesPerSecond.toFixed(1) + '</td></tr>\n';
}

function viewTimers(req, res, next) {
    let stats = TimingStatistics.getInstance();
    let refresh = Number(req.query.refresh || 10);
    let points = stats.downsample(500);

    let page = '<HTML><HEAD><TITLE>CodeStream Timing Statistics</TITLE>\n';
    if (refresh > 0) page += '<meta http-equiv="refresh" content="' + refresh + '">\n';
    page += '<style>body{font-family:sans-serif;margin:20px;max-width:960px} table{border-collapse:collapse}' +
        'td,th{border:1px solid #ccc;padding:4px 8px;text-align:right} td:first-child,th:first-child{text-align:left}</style>\n';
    page += '</HEAD><BODY><H1>Timing Statistics</H1>\n';
    page += '<p><a href="/">&laquo; Back to clones</a> | <a href="/timers.json">JSON</a> | ' +
        (refresh > 0 ? 'auto-refresh every ' + refresh + ' s (<a href="/timers?refresh=0">stop</a>)'
                     : '<a href="/timers?refresh=10">auto-refresh</a>') + '</p>\n';
    page += '<P>' + getStatistics() + ' Heap used: ' + (process.memoryUsage().heapUsed / 1048576).toFixed(0) + ' MB. ' +
        'Uptime: ' + ((Date.now() - stats.startTime) / 1000).toFixed(0) + ' s.</P>\n';

    page += '<h2>Summary</h2>\n<table><tr><th>Window</th><th>Files</th><th>Avg total</th><th>Median total</th>' +
        '<th>95th pct</th><th>Max</th><th>Avg match</th><th>Time / line</th><th>Files / s</th></tr>\n';
    page += summaryRowHTML('All files', stats.summary());
    page += summaryRowHTML('Last 1000 files', stats.summary(1000));
    page += summaryRowHTML('Last 100 files', stats.summary(100));
    page += '</table>\n<p><small>Time / line = total processing time divided by total number of lines (normalised for file size).' +
        (points.length < stats.numberOfRecords ? ' Charts show averages over buckets of ' +
         Math.ceil(stats.numberOfRecords / points.length) + ' files.' : '') + '</small></p>\n';

    page += '<h2>Trends</h2>\n';
    page += svgLineChart('Processing time per file', points,
                         [{label: 'total', color: '#1f77b4', key: 'totalUs'}, {label: 'match detection', color: '#ff7f0e', key: 'matchUs'}], fmtUs);
    page += svgLineChart('Processing time per line (normalised)', points,
                         [{label: 'total / line', color: '#2ca02c', key: 'totalUsPerLine'}], fmtUs);
    page += svgLineChart('Clones found so far', points,
                         [{label: 'clones so far', color: '#d62728', key: 'clonesSoFar'}], v => v.toFixed(0));
    page += svgLineChart('Heap used', points,
                         [{label: 'heap MB', color: '#9467bd', key: 'heapMB'}], v => v.toFixed(0) + ' MB');

    page += '<h2>Last 20 files</h2>\n<table><tr><th>#</th><th>File</th><th>Lines</th><th>Total</th><th>Match</th><th>Per line</th></tr>\n';
    stats.records.slice(-20).reverse().forEach( r => {
        page += '<tr><td>' + r.index + '</td><td style="text-align:left">' + escapeHTML(r.name) + '</td><td>' + r.lines + '</td><td>' +
            fmtUs(r.totalUs) + '</td><td>' + fmtUs(r.matchUs) + '</td><td>' + fmtUs(r.totalUsPerLine) + '</td></tr>\n';
    });
    page += '</table>\n</BODY></HTML>';
    res.send(page);
}

// Some helper functions
// --------------------
// PASS is used to insert functions in a Promise stream and pass on all input parameters untouched.
PASS = fn => d => {
    try {
        fn(d);
        return d;
    } catch (e) {
        throw e;
    }
};

const STATS_FREQ = 100;
const URL = process.env.URL || 'http://localhost:8080/';
var lastFile = null;

function maybePrintStatistics(file, cloneDetector, cloneStore) {
    if (0 == cloneDetector.numberOfProcessedFiles % STATS_FREQ) {
        console.log('Processed', cloneDetector.numberOfProcessedFiles, 'files and found', cloneStore.numberOfClones, 'clones.');
        let timers = Timer.getTimers(file);
        let str = 'Timers for last file processed: ';
        for (t in timers) {
            str += t + ': ' + (timers[t] / (1000n)) + ' µs '
        }
        console.log(str);
        console.log('List of found clones available at', URL);
    }

    return file;
}

// Processing of the file
// --------------------
function processFile(filename, contents) {
    let cd = new CloneDetector();
    let cloneStore = CloneStorage.getInstance();

    return Promise.resolve({name: filename, contents: contents} )
        //.then( PASS( (file) => console.log('Processing file:', file.name) ))
        .then( (file) => Timer.startTimer(file, 'total') )
        .then( (file) => cd.preprocess(file) )
        .then( (file) => cd.transform(file) )

        .then( (file) => Timer.startTimer(file, 'match') )
        .then( (file) => cd.matchDetect(file) )
        .then( (file) => cloneStore.storeClones(file) )
        .then( (file) => Timer.endTimer(file, 'match') )

        .then( (file) => cd.storeFile(file) )
        .then( (file) => Timer.endTimer(file, 'total') )
        .then( PASS( (file) => lastFile = file ))
        // Store the timers of every file; shown on /timers (and /timers.json)
        .then( PASS( (file) => TimingStatistics.getInstance().record(file, cloneStore.numberOfClones) ))
        .then( PASS( (file) => maybePrintStatistics(file, cd, cloneStore) ))
        .catch( console.log );
};

/*
1. Preprocessing: Remove uninteresting code, determine source and comparison units/granularities
2. Transformation: One or more extraction and/or transformation techniques are applied to the preprocessed code to obtain an intermediate representation of the code.
3. Match Detection: Transformed units (and/or metrics for those units) are compared to find similar source units.
4. Formatting: Locations of identified clones in the transformed units are mapped to the original code base by file location and line number.
5. Post-Processing and Filtering: Visualisation of clones and manual analysis to filter out false positives
6. Aggregation: Clone pairs are aggregated to form clone classes or families, in order to reduce the amount of data and facilitate analysis.
*/
