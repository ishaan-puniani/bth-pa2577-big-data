// Trend analysis of processing time per unit versus the number of already processed units.
//
// points: [{x, y}] where x = number of units in the collection after a sampling interval
//                        y = milliseconds per new unit during that interval
//
// Fits both a linear model      y = a + b*x
// and an exponential model      y = A * e^(k*x)   (least squares on ln y)
// and compares them by R^2 computed on y itself, so the two are comparable.

function linearFit(xs, ys) {
    const n = xs.length;
    const mx = xs.reduce((s, v) => s + v, 0) / n;
    const my = ys.reduce((s, v) => s + v, 0) / n;
    let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
        sxx += (xs[i] - mx) * (xs[i] - mx);
        sxy += (xs[i] - mx) * (ys[i] - my);
    }
    const slope = sxx === 0 ? 0 : sxy / sxx;
    return { slope, intercept: my - slope * mx };
}

function rSquared(ys, predicted) {
    const my = ys.reduce((s, v) => s + v, 0) / ys.length;
    let ssRes = 0, ssTot = 0;
    for (let i = 0; i < ys.length; i++) {
        ssRes += (ys[i] - predicted[i]) ** 2;
        ssTot += (ys[i] - my) ** 2;
    }
    return ssTot === 0 ? 1 : 1 - ssRes / ssTot;
}

function analyse(points) {
    const pts = points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && p.y > 0);
    if (pts.length < 3) return null;

    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const lin = linearFit(xs, ys);
    const linPred = xs.map(x => lin.intercept + lin.slope * x);
    const r2Linear = rSquared(ys, linPred);

    const ex = linearFit(xs, ys.map(y => Math.log(y)));
    const A = Math.exp(ex.intercept), k = ex.slope;
    const expPred = xs.map(x => A * Math.exp(k * x));
    const r2Exp = rSquared(ys, expPred);

    const meanY = ys.reduce((s, v) => s + v, 0) / ys.length;
    const xMin = Math.min(...xs), xMax = Math.max(...xs);
    // Relative change of the fitted time per unit over the observed range of x
    const relChange = meanY === 0 ? 0 : (lin.slope * (xMax - xMin)) / meanY;

    let trend = 'roughly constant';
    if (relChange > 0.10) trend = 'increasing';
    else if (relChange < -0.10) trend = 'decreasing';

    let shape = '-';
    if (trend !== 'roughly constant') shape = (r2Exp > r2Linear + 0.05) ? 'exponential' : 'linear';

    return {
        n: pts.length,
        meanMsPerUnit: meanY,
        slopeMsPerUnitPerUnit: lin.slope,
        intercept: lin.intercept,
        r2Linear,
        expA: A,
        expK: k,
        r2Exp,
        relChange,
        trend,
        shape,
    };
}

module.exports = { analyse, linearFit, rSquared };
