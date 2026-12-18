// Tests the TERRAIN block of index.html (relief for 3D): the grid, water levels that only fall downstream, the height raster
// and the mesh heights (the riverbed always under the water, banks above it), on synthetic water and on the real layer.
// Usage: node tests/terrain.test.js index.html layer1739.json
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync(process.argv[2], 'utf8');
const cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
const code = cut('/* MATH-BEGIN', '/* MATH-END */') + cut('/* LAYER-BEGIN', '/* LAYER-END */') + cut('/* TERRAIN-BEGIN', '/* TERRAIN-END */');
const K = new Function('"use strict";\n' + code + '\nreturn {buildWarp, BASE_PAIRS, parseLayerFile, mergeLayer, noEdits, YAUZA_AXIS, TERR, ' +
  'terrAxis, terrRegional, terrHydrology, terrRaster, terrGrid, terrHeights, terrSurface, terrFlatten, tInArea, tLine};')();
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); }
};

/* from the mouth upwards the level never falls */
const climbs = (L, mouth) => {
  const seq = mouth === 0 ? L : L.slice().reverse();
  for (let i = 1; i < seq.length; i++) if (seq[i] < seq[i - 1] - 1e-6) return false;
  return true;
};
/* along a stream, every metre (but the last 3 m at either end — a source just ends): the ground (mesh surface) is under the water */
const underWater = (G, s, L, half) => {
  let n = 0, dry = 0;
  const end = (x, z) => Math.min(Math.hypot(x - s.pts[0][0], z - s.pts[0][1]), Math.hypot(x - s.pts[s.pts.length - 1][0], z - s.pts[s.pts.length - 1][1])) < 3;
  for (let k = 0; k + 1 < s.pts.length; k++) {
    const p = s.pts[k], q = s.pts[k + 1], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (let d = 0; d < len; d += 1) {
      const x = p[0] + (q[0] - p[0]) * d / len, z = p[1] + (q[1] - p[1]) * d / len;
      if (Math.abs(x) > half - 15 || Math.abs(z) > half - 15 || end(x, z)) continue;
      n++;
      if (G(x, z) > L[k] + (L[k + 1] - L[k]) * d / len - 0.05) dry++;
    }
  }
  return {n, dry};
};

/* ---- synthetic valley: the Yauza runs north–south along x = 0; a river comes from the east, a brook falls into it,
   a pond sits on the river, a lone stream lies far away */
const ax = K.terrAxis([[0, -900], [0, 900]]);
const reg = (x, z) => K.terrRegional(ax, x, z)[0];
const yauza = {id: 'Y', ring: [[-20, -900], [20, -900], [20, 900], [-20, 900]]};
const pond = {id: 'P', ring: [[200, -30], [260, -30], [260, 30], [200, 30]]};
const river = {id: 'R', w: 5, pts: [[500, 10], [350, 0], [230, 0], [120, 5], [15, 0]]};       /* source → Yauza, through the pond */
const brook = {id: 'B', w: 2, pts: [[300, 200], [310, 100], [300, 4]]};                         /* source → the river */
const lone = {id: 'L', w: 2, pts: [[-400, -500], [-300, -420]]};
const streams = [river, brook, lone], waters = [yauza, pond];
const hyd = K.terrHydrology(ax, streams, waters, reg);

test('grid: symmetric, ends at ±half, the step grows outwards and there is no sliver at the edge', () => {
  for (const [half, s0, k] of [[512, 1.5, 130], [1024, 3, 200]]) {
    const X = K.terrGrid(half, s0, k), n = X.length;
    assert.strictEqual(X[0], -half);
    assert.strictEqual(X[n - 1], half);
    for (let i = 0; i < n; i++) assert(Math.abs(X[i] + X[n - 1 - i]) < 1e-9, 'symmetric');
    const mid = (n - 1) / 2;
    assert(Math.abs(X[mid + 1] - X[mid] - s0) < 1e-9, 'step s0 in the middle');
    for (let i = mid + 1; i < n - 2; i++) assert(X[i + 1] - X[i] >= X[i] - X[i - 1] - 1e-9, 'the step grows');
    assert(X[n - 1] - X[n - 2] >= 0.5 * (X[n - 2] - X[n - 3]), 'no sliver at the edge');
  }
});

test('regional: the valley floor is at the Yauza, the land rises away from it', () => {
  assert(Math.abs(reg(0, 0)) < 1e-9);
  assert(reg(100, 0) > 0 && reg(300, 0) > reg(100, 0) && reg(1500, 0) > reg(300, 0));
  assert(reg(5000, 0) < K.TERR.aY + 1e-9);
});

test('hydrology: the Yauza area, the river falls into it, the brook into the river, the pond on the river', () => {
  assert(hyd.yauza.Y && !hyd.yauza.P, 'the Yauza area is recognised by the axis');
  assert.strictEqual(hyd.mouth.R, river.pts.length - 1, 'the river mouth is at the Yauza');
  assert(Math.abs(hyd.st.R[hyd.mouth.R] - hyd.wa.Y) < 1e-9, 'the river enters at the Yauza level');
  for (const s of streams) assert(climbs(hyd.st[s.id], hyd.mouth[s.id]), s.id + ': the level never falls upstream');
  assert.strictEqual(hyd.mouth.B, brook.pts.length - 1, 'the brook mouth is at the river');
  const n = K.tLine(river.pts, ...brook.pts[brook.pts.length - 1]), Lr = hyd.st.R[n.i] + (hyd.st.R[n.i + 1] - hyd.st.R[n.i]) * n.t;
  assert(Math.abs(hyd.st.B[hyd.mouth.B] - Lr) < 1e-6, 'the brook enters at the river level there');
  assert(hyd.wa.P > hyd.wa.Y, 'the pond is above the Yauza');
  river.pts.forEach((p, i) => { if (K.tInArea(pond, p[0], p[1])) assert(hyd.st.R[i] <= hyd.wa.P + 1e-9, 'in the pond the river is at the pond level'); });
  assert(hyd.st.R[0] > hyd.wa.P, 'upstream of the pond the river is higher');
  assert(hyd.st.L.every(v => isFinite(v)), 'a lone stream still gets levels');
  for (const s of streams) {
    const L = hyd.st[s.id], inc = K.TERR.inc(s.w);
    s.pts.forEach((p, i) => { if (!K.tInArea(pond, p[0], p[1])) assert(L[i] <= reg(p[0], p[1]) - inc + 1e-6 || i === hyd.mouth[s.id] || L[i] < reg(p[0], p[1]), s.id + ': the stream lies below its land'); });
  }
});

const half = 600, cell = 2, ras = K.terrRaster(ax, streams, waters, hyd, half, cell, [0, 0]);
test('raster: water cells are under the water, the bank right by it is above, the land rises away from the river', () => {
  let wet = 0;
  for (let c = 0; c < ras.h.length; c++) {
    if (ras.e[c] < 0) { wet++; assert(ras.h[c] <= ras.lev[c] - 0.19, 'a wet cell under the water'); }
    else if (ras.e[c] < 2.5 && isFinite(ras.lev[c])) assert(ras.h[c] >= ras.lev[c] + 0.079, 'a bank cell above the water');
  }
  assert(wet > 1000, 'there is water');
  const at = (x, z) => ras.h[Math.round((z - ras.x0) / cell) * ras.n + Math.round((x - ras.x0) / cell)];
  assert(at(400, 30) > at(400, 10) && at(400, 80) > at(400, 30), 'the river valley rises to the north');
  assert(at(400, -30) > at(400, 8) && at(400, -80) > at(400, -30), 'the river valley rises to the south');
});

test('mesh: along every stream the ground is under the water; in the pond too; a pier ledge cuts the bank', () => {
  for (const [s0, k] of [[1.5, 130], [3, 200]]) {
    const X = K.terrGrid(half, s0, k), H = K.terrHeights(ras, X, streams, waters, hyd), G = K.terrSurface(X, H);
    for (const s of streams) {
      const r = underWater(G, s, hyd.st[s.id], half);
      assert(r.n > 20 && r.dry === 0, s.id + ': dry ' + r.dry + ' of ' + r.n);
    }
    for (let x = 205; x < 256; x += 5) for (let z = -25; z < 26; z += 5) assert(G(x, z) <= hyd.wa.P - 0.15, 'the pond floor');
    const n = X.length, i = (n - 1) / 2 + 3, j = (n - 1) / 2 - 2;
    assert(Math.abs(G(X[i], X[j]) - H[j * n + i]) < 1e-6, 'the surface goes through the nodes');
    const ring = [[400, -60], [420, -60], [420, -40], [400, -40]], Y = hyd.wa.P + 0.1;
    K.terrFlatten(X, H, ring, Y);
    assert(G(410, -50) <= Y - 0.12 + 1e-6, 'under the deck the ground is cut down');
  }
});

/* ---- the real layer, around the Chechera and around the upper Yauza */
const warp = K.buildWarp(K.BASE_PAIRS);
const file = K.parseLayerFile(JSON.parse(fs.readFileSync(process.argv[3], 'utf8')));
const merged = K.mergeLayer(file, K.noEdits());
for (const O of [[943, 600], [1380, 180]]) {
  test('real layer around ' + O + ': levels climb upstream, ponds have levels, the ground is under every stream', () => {
    const [lat0, lon0] = warp.toMap(O[0], O[1]), kx = 111320 * Math.cos(lat0 * Math.PI / 180), kz = 110574;
    const P = (u, v) => { const q = warp.toMap(u, v); return [(q[1] - lon0) * kx, -(q[0] - lat0) * kz]; };
    const ringXZ = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(P(r[i], r[i + 1])); return o; };
    const ax2 = K.terrAxis(ringXZ(K.YAUZA_AXIS));
    const st = merged.streams.map(r => ({id: r.id, w: r.w, pts: ringXZ(r.pts)}));
    const wa = merged.areas.filter(a => a.k === 'w').map(a => ({id: a.id, ring: ringXZ(a.rings[0]), holes: a.rings.slice(1).map(ringXZ)}));
    const h2 = K.terrHydrology(ax2, st, wa, (x, z) => K.terrRegional(ax2, x, z)[0]);
    for (const s of st) {
      assert(h2.st[s.id] && h2.st[s.id].every(v => isFinite(v)), s.id + ': levels');
      assert(climbs(h2.st[s.id], h2.mouth[s.id]), s.id + ': the level never falls upstream');
    }
    for (const a of wa) assert(isFinite(h2.wa[a.id]), a.id + ': pond level');
    const r2 = K.terrRaster(ax2, st, wa, h2, 512, 2, [0, 0]), X = K.terrGrid(512, 1.5, 130), G = K.terrSurface(X, K.terrHeights(r2, X, st, wa, h2));
    let seen = 0;
    for (const s of st) {
      const r = underWater(G, s, h2.st[s.id], 512);
      seen += r.n;
      assert(r.dry <= Math.max(1, r.n * 0.005), s.id + ': dry ' + r.dry + ' of ' + r.n);
    }
    assert(seen > 50, 'streams in the scene');
  });
}

console.log(failures ? '\n' + failures + ' failed' : '\nall passed');
process.exit(failures ? 1 : 0);
