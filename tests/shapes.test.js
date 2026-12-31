/* Outlines put together and cut out: node tests/shapes.test.js (from the site root). The code is taken from index.html as it is.
   A river drawn in pieces is one river — on the map and in 3D there is neither a line nor a bank at the seams, its water falls smoothly;
   what is drawn over a settlement (a vegetable garden, an orchard, a church) is cut out of it exactly: no yards, fences or lanes there. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + 1); assert(i >= 0 && j > i, a); return html.slice(i, j); };
const K = new Function('FILE', section('/* MATH-BEGIN', '/* MATH-END') + section('/* LAYER-BEGIN', '/* LAYER-END') + section('/* YARDS-BEGIN', '/* YARDS-END') + section('/* TERRAIN-BEGIN', '/* TERRAIN-END') + section('const MODELS =', 'const maybeOff =') + `
  const warp = buildWarp(BASE_PAIRS), file = parseLayerFile(FILE);
  return {warp, MODELS, merged: (era, e) => mergeLayer(file, Object.assign(noEdits(), e || {}), era || 'all'), polyBuild, polyArea, polyHas, joinWater, ringArea, insideRings, yardsOf, yardBuild, yArea, yIn, yBox, ySeg,
    YAUZA_AXIS, terrAxis, terrAxisAt, terrSoft, terrRegional, terrHydrology, terrRaster, terrGrid, terrHeights, terrSurface, tInArea};`
)(JSON.parse(fs.readFileSync(path.join(root, 'layer1739.json'), 'utf8')));
let failed = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n     ', e.message); } };

const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], any = (...R) => (x, y) => R.some(r => K.polyHas(r, x, y));
const build = (rs, f) => K.polyBuild(rs, f, 0.05), areas = l => l.map(r => +K.polyArea(r).toFixed(2)).sort((a, b) => b - a);
test('outlines: side by side, overlapping, with a hole, with a corner bitten off, touching at a corner', () => {
  const A = sq(0, 0, 10), side = sq(10, 0, 10), over = sq(5, 5, 10), hole = sq(3, 3, 4), corner = sq(10, 10, 10);
  assert.deepEqual(areas(build([A, side], any(A, side))), [200]);
  assert.deepEqual(areas(build([A, over], any(A, over))), [175]);
  assert.deepEqual(areas(build([A, hole], (x, y) => K.polyHas(A, x, y) && !K.polyHas(hole, x, y))), [100, -16]);
  assert.deepEqual(areas(build([A, over], (x, y) => K.polyHas(A, x, y) && !K.polyHas(over, x, y))), [75]);
  assert.deepEqual(areas(build([A, corner], any(A, corner))), [100, 100], 'two outlines, not one that crosses itself');
  assert.deepEqual(areas(build([A, A.slice().reverse()], any(A))), [100], 'the same outline twice');
});
test('outlines: marks of the sides are kept; a common edge drawn with small slips closes', () => {
  const A = [[0, 0, 'n'], [10, 0, 'e'], [10, 10, 's'], [0, 10, 'w']], B = [[10.03, -0.02], [20, 0], [20, 10], [9.98, 10.04]];
  assert.deepEqual(new Set(build([A], any(A))[0].map(p => p[2])), new Set(['n', 'e', 's', 'w']));
  const u = build([A, B], any(A, B));
  assert.equal(u.length, 1);
  assert(!u[0].some(p => p[2] === 'e'), 'nothing is left of the common edge');
});

for (const era of ['all', 'peter']) {
  const M = K.merged(era), W = M.areas.filter(f => f.k === 'w'), J = K.joinWater(M.areas), rivers = J.filter(f => f.parts), yauza = rivers.find(f => f.parts.length > 3);
  test(era + ': the Yauza drawn in pieces is one area with the island as a hole; ponds by themselves stay as they were', () => {
    assert(yauza, 'the river is put together');
    const sum = yauza.parts.reduce((s, f) => s + K.ringArea(f.rings[0]), 0), one = yauza.rings.reduce((s, r, i) => s + (i ? -1 : 1) * K.ringArea(r), 0);
    assert(one > sum - 2 && one < sum + 6, `${sum} ≠ ${one}`);                      /* a chink at a seam (4.9 below the Palace bridge) is closed with water */
    assert.equal(yauza.rings.length, 2, 'the island');
    assert(!K.insideRings(yauza.rings, 1390, 200) && K.insideRings(yauza.rings, 1337, 345) && K.insideRings(yauza.rings, 1197, 758), 'the island is dry, the seams are water');
    assert.equal(J.filter(f => f.k === 'w').length, W.length - rivers.reduce((s, f) => s + f.parts.length - 1, 0));
    assert.deepEqual(J.filter(f => f.k !== 'w'), M.areas.filter(f => f.k !== 'w'), 'everything else is the same');
    assert(W.filter(f => !rivers.some(r => r.parts.includes(f))).every(f => J.includes(f)));
  });
}
test('a piece moved away is a pond again; drawn over each other they are still one', () => {
  const f = (id, x, y) => ({id, k: 'w', rs: [[x, y, x + 20, y, x + 20, y + 20, x, y + 20]]}), M = K.merged('all', {add: [f('ua', 300, 300), f('ub', 315, 305), f('uc', 360, 300)]});
  const J = K.joinWater(M.areas), one = J.find(o => o.parts && o.parts.some(p => p.id === 'ua'));
  assert.deepEqual(one.parts.map(p => p.id), ['ua', 'ub']);
  assert(Math.abs(K.ringArea(one.rings[0]) - (800 - 5 * 15)) < 0.5);
  assert(J.some(o => o.id === 'uc' && !o.parts));
});

/* the Yauza falls by 4 m, most of it in two places — the made-up ground of the browser check */
for (const O of [[1338, 348], [1197, 758], [888, 980]]) {
  test('relief at the seam ' + O + ': the level changes smoothly, the bed is under the water, no step', () => {
    const [lat0, lon0] = K.warp.toMap(...O), kx = 111320 * Math.cos(lat0 * Math.PI / 180), kz = 110574, P = (u, v) => { const q = K.warp.toMap(u, v); return [(q[1] - lon0) * kx, -(q[0] - lat0) * kz]; };
    const R = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(P(r[i], r[i + 1])); return o; }, pts = R(K.YAUZA_AXIS), flat = K.terrAxis(pts), M = K.merged();
    const base = (x, z) => { const [d] = K.terrAxisAt(flat, x, z); let best = Infinity, s = 0; pts.forEach((p, i) => { const l = Math.hypot(p[0] - x, p[1] - z); if (l < best) { best = l; s = flat.s[i] / flat.len; } }); return 7 - 1.6 * s - 1.2 / (1 + Math.exp(-(s - 0.25) * 60)) - 1.2 / (1 + Math.exp(-(s - 0.6) * 60)) + 20 * (1 - Math.exp(-d / 600)); };
    const ax = K.terrAxis(pts, base), J = K.joinWater(M.areas), st = M.streams.map(r => ({id: r.id, w: r.w, pts: R(r.pts)})), wa = J.filter(f => f.k === 'w').map(f => ({id: f.id, ring: R(f.rings[0]), holes: f.rings.slice(1).concat(f.cut || []).map(R)}));
    const hyd = K.terrHydrology(ax, st, wa, (x, z) => K.terrRegional(ax, x, z)[0]), river = J.find(f => f.parts && f.parts.length > 3), a = wa.find(q => q.id === river.id);
    assert(hyd.yauza[river.id]);
    const ras = K.terrRaster(ax, st, wa, hyd, 512, 4, [0, 0]), X = K.terrGrid(512, 3, 200), G = K.terrSurface(X, K.terrHeights(ras, X, st, wa, hyd));
    let n = 0, dry = 0, step = 0, deep = 0, off = 0;
    for (let x = -150; x <= 150; x += 3) for (let z = -150; z <= 150; z += 3) {
      if (!K.tInArea(a, x, z) || [a.ring, ...a.holes].some(r => r.some((p, i) => K.ySeg(x, z, p, r[(i + 1) % r.length]) < 5))) continue;
      n++;
      const L = hyd.soft(x, z), c = Math.round((z + 512) / 4) * ras.n + Math.round((x + 512) / 4);
      if (G(x, z) > L - 0.1) dry++;
      deep = Math.max(deep, L - G(x, z));
      off = Math.max(off, Math.abs(ras.lev[c] - L));
      step = Math.max(step, Math.abs(hyd.soft(x, z) - hyd.soft(x + 3, z)), Math.abs(hyd.soft(x, z) - hyd.soft(x, z + 3)));
    }
    assert(n > 500, 'water here: ' + n);
    assert.equal(dry, 0, `${dry} of ${n} dry`);
    assert(step < 0.12, 'a step of ' + step.toFixed(2) + ' m on 3 m');
    assert(off < 0.35, 'the raster takes the level of another place: ' + off.toFixed(2) + ' m off');
    assert(deep < 2.2, 'a pit of ' + deep.toFixed(2) + ' m');
  });
}

for (const era of ['all', 'peter']) {
  test(era + ': yards, lanes and fences keep off what is drawn over their quarter — vegetable gardens, orchards, churches, water', () => {
    const set = K.yardsOf(K.merged(era), K.MODELS.filter(m => era === 'all' || !m.later), K.warp);
    set.list.forEach(K.yardBuild);
    const lap = (P, r) => { const a = K.yBox(P), b = K.yBox(r); return a[0] > b[2] || a[2] < b[0] || a[1] > b[3] || a[3] < b[1] ? 0 : K.polyBuild([P, r], (x, z) => K.yIn(P, x, z) && K.yIn(r, x, z), 0.2).reduce((s, q) => s + K.yArea(q), 0); };
    const near = (x, z, r, m) => r.some((p, i) => K.ySeg(x, z, p, r[(i + 1) % r.length]) < m);
    let gardens = 0;
    set.list.forEach(q => {
      const on = set.env.areas.filter(o => o !== q.a && o.o > q.a.o && !'hd'.includes(o.f.k)).map(o => ({o, r: o.rings[0]})), mid = P => [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length];
      on.forEach(({o, r}) => {
        const s = q.lots.map(l => l.ring).concat(q.lanes, q.wild.map(w => w.ring)).reduce((n, P) => n + lap(P, r), 0);
        assert(s < 90, `${q.id}: ${Math.round(s)} m² on ${o.f.k} ${o.f.id}`);
        if (o.f.k === 'o' && K.yIn(q.a.rings[0], ...mid(r))) gardens++;
      });
      q.lots.concat(q.wild).forEach(l => l.items.forEach(i => {
        const c = i.t === 'f' ? mid([i.p, i.q]) : i.cs ? mid(i.cs) : null;
        if (c) on.forEach(({o, r}) => assert(!K.yIn(r, ...c) || near(...c, r, 1.3), `${l.id}: ${i.t} ${i.n || ''} on ${o.f.k} ${o.f.id}`));
      }));
    });
    assert(gardens >= 2, 'gardens in the middle of quarters: ' + gardens);
  });
}
console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
process.exit(failed ? 1 : 0);
