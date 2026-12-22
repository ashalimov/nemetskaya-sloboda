// Tests the TERRAIN block of index.html (relief for 3D): the grid, water levels that only fall downstream, the height raster
// and the mesh heights (the riverbed always under the water, banks above it), on synthetic water and on the real layer;
// and the real heights: cleaning SRTM of roofs, reading the tiles, streams laid into a real ground.
// Usage: node tests/terrain.test.js index.html layer1739.json
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync(process.argv[2], 'utf8');
const cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
const code = cut('/* MATH-BEGIN', '/* MATH-END */') + cut('/* LAYER-BEGIN', '/* LAYER-END */') + cut('/* TERRAIN-BEGIN', '/* TERRAIN-END */');
const K = new Function('"use strict";\n' + code + '\nreturn {buildWarp, BASE_PAIRS, parseLayerFile, mergeLayer, noEdits, YAUZA_AXIS, TERR, ' +
  'terrAxis, terrRegional, terrHydrology, terrRaster, terrGrid, terrHeights, terrSurface, terrFlatten, tInArea, tLine, ' +
  'terrDown, terrDemClean, terrDemSampler, terrAxisAt, terrPad, terrHole};')();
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

test('a bay: water drawn right up to the Yauza stands at its level, and so does what is drawn up to the bay; a pond that only touches it with a corner does not', () => {
  const bay = {id: 'Z', ring: [[20.4, -300], [300, -320], [320, -250], [19.7, -260]]}, next = {id: 'Z2', ring: [[300, -319], [500, -330], [500, -240], [320.5, -251]]};
  const corner = {id: 'C', ring: [[20, 400], [90, 380], [90, 420]]};
  const h = K.terrHydrology(ax, streams, [next, bay, corner, pond, yauza], reg);
  assert.deepStrictEqual([h.wa.Z, h.wa.Z2], [h.wa.Y, h.wa.Y]);
  assert(h.yauza.Z && h.yauza.Z2 && !h.yauza.C && !h.yauza.P);
  assert(Math.abs(h.wa.C - h.wa.Y) > 0.1, 'a pond by itself has its own level');
  assert.deepStrictEqual([h.wa.P, h.st], [hyd.wa.P, hyd.st], 'the other levels are the same');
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

test('a pad under a model building: level inside (with the plinth falling to the river), a smooth seam, untouched beyond', () => {
  const X = K.terrGrid(512, 1.5, 130), n = X.length, H = new Float32Array(n * n);
  const ground = (x, z) => 5 + 0.08 * x + 0.02 * z;                         /* a slope down to the west */
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = ground(X[i], X[j]);
  const c = [30, -20], a = 100 * Math.PI / 180, u = [Math.cos(a), Math.sin(a)], box = [-41, 41, -12, 14.5], B = 10;
  const Y0 = 7, s = z => Y0 - 1.5 * Math.min(1, Math.max(0, (10.5 - z) / 21));
  K.terrPad(X, H, c, u, box, B, s);
  const G = K.terrSurface(X, H), W = (lx, lz) => [c[0] + u[0] * lx - u[1] * lz, c[1] + u[1] * lx + u[0] * lz];
  for (const lx of [-38, -5, 0, 5, 38]) for (const lz of [-11.5, -10.5, -3, 0, 6, 10.5, 13.5]) {
    const p = W(lx, lz);
    const tol = Math.abs(Math.abs(lz) - 10.5) < 1.6 ? 0.045 : 0.003;            /* at the plinth's kinks the grid rounds off a few cm */
    assert(Math.abs(G(p[0], p[1]) - s(lz)) < tol, 'inside: ' + lx + ',' + lz + ' ' + G(p[0], p[1]).toFixed(3) + ' vs ' + s(lz).toFixed(3));
  }
  for (const [lx, lz] of [[0, 14.5 + B + 2], [0, -12 - B - 2], [41 + B + 2, 0], [-41 - B - 3, 5]]) {
    const p = W(lx, lz);
    assert(Math.abs(G(p[0], p[1]) - ground(p[0], p[1])) < 1e-4, 'beyond the seam the ground is its own');
  }
  let worst = 0;                                                             /* the seam has no step: the slope stays gentle */
  for (let d = 0; d < B + 2; d += 0.25) {
    const p = W(10, 14.5 + d), q = W(10, 14.5 + d + 0.25);
    worst = Math.max(worst, Math.abs(G(q[0], q[1]) - G(p[0], p[1])) / 0.25);
  }
  assert(worst < 0.6, 'steepest on the seam: ' + worst.toFixed(2));
});

test('a pad gives way to foreign water: the pond and its bank stay, the pad fades in over 8 m, no step', () => {
  const X = K.terrGrid(256, 1.5, 130), n = X.length, H = new Float32Array(n * n);
  const ground = (x, z) => 9;                                               /* 5 m higher than the pad: it cuts in */
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = ground(X[i], X[j]);
  const e = (x, z) => Math.hypot(x + 75, z) - 12;                           /* a neighbour's pond (radius 12 m) poking into the pad's west edge */
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (e(X[i], X[j]) < 0) H[j * n + i] = 6;   /* its pit */
  const before = H.slice(), box = [-66, 66, -40, 40], Y = 4;
  const hold = (x, z) => 1 - Math.min(1, Math.max(0, (e(x, z) - 1) / 8));   /* as in build3D: a linear fade */
  K.terrPad(X, H, [0, 0], [1, 0], box, 10, () => Y, hold);
  let kept = 0, levelled = 0, steep = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = X[i], z = X[j], k = j * n + i;
    if (e(x, z) <= 1) { assert(H[k] === before[k], 'the pond and its bank are untouched at ' + x + ',' + z); kept++; }
    else if (e(x, z) >= 9 && x > -66 && x < 66 && z > -40 && z < 40) { assert(Math.abs(H[k] - Y) < 1e-6, 'levelled at ' + x + ',' + z); levelled++; }
    if (i + 1 < n && Math.abs(x) < 80 && Math.abs(z) < 50 && e(x, z) > 0 && e(X[i + 1], z) > 0 && Math.abs(H[k + 1] - H[k]) / (X[i + 1] - x) > 1.2) steep++;   /* outside the pit */
  }
  assert(kept > 50 && levelled > 1000, kept + ' kept, ' + levelled + ' levelled');
  assert(!steep, steep + ' steps steeper than 1.2 between neighbouring nodes');
});

test('a hole under the stone pond of a model: cut exactly along its edge, nothing inside, the rest of the ground intact', () => {
  /* a sloping grid mesh (like the 3D ground) and a rotated 64 × 24 m pond that does not sit on the nodes */
  const X = K.terrGrid(120, 1.5, 130), n = X.length, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [];
  const ground = (x, z) => 3 + 0.05 * x - 0.03 * z;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    pos.set([X[i], ground(X[i], X[j]), X[j]], k * 3); uv.set([(X[i] + 120) / 240, (120 - X[j]) / 240], k * 2);
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, d, a, d, b); }
  const a = 120.5 * Math.PI / 180, h = {c: [7.3, -4.1], u: [Math.sin(a), -Math.cos(a)], box: [-31.958, 31.958, 16.042, 39.958]};
  const out = K.terrHole(pos, uv, new Uint32Array(idx), [h]);
  const loc = (x, z) => { const dx = x - h.c[0], dz = z - h.c[1]; return [dx * h.u[0] + dz * h.u[1], -dx * h.u[1] + dz * h.u[0]]; };
  const area = (I, P) => { let s = 0; for (let t = 0; t < I.length; t += 3) { const [p, q, r] = [I[t], I[t + 1], I[t + 2]].map(v => [P[v * 3], P[v * 3 + 2]]);
    s += ((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) / 2; } return s; };
  const hole = (h.box[1] - h.box[0]) * (h.box[3] - h.box[2]);
  /* winding as before (the same sign), and the area lost is exactly the pond's */
  const A0 = area(idx, pos), A1 = area(out.idx, out.pos);
  assert(Math.sign(A0) === Math.sign(A1), 'the triangles keep their winding');
  assert(Math.abs(Math.abs(A0) - Math.abs(A1) - hole) < 0.01, 'area lost ' + (Math.abs(A0) - Math.abs(A1)).toFixed(3) + ' vs the pond ' + hole.toFixed(3));
  /* no ground left inside: every kept triangle's centroid is outside (or on the edge of) the pond */
  let inside = 0, offPlane = 0, uvOff = 0;
  for (let t = 0; t < out.idx.length; t += 3) {
    const v = [out.idx[t], out.idx[t + 1], out.idx[t + 2]], cx = v.reduce((s, k) => s + out.pos[k * 3], 0) / 3, cz = v.reduce((s, k) => s + out.pos[k * 3 + 2], 0) / 3;
    const [lx, lz] = loc(cx, cz);
    if (lx > h.box[0] + 1e-3 && lx < h.box[1] - 1e-3 && lz > h.box[2] + 1e-3 && lz < h.box[3] - 1e-3) inside++;
  }
  /* every vertex — old or new on the edge — lies on the ground's plane and has its uv */
  for (let k = 0; k < out.pos.length / 3; k++) {
    const x = out.pos[k * 3], y = out.pos[k * 3 + 1], z = out.pos[k * 3 + 2];
    if (Math.abs(y - ground(x, z)) > 1e-3) offPlane++;
    if (Math.abs(out.uv[k * 2] - (x + 120) / 240) > 1e-5 || Math.abs(out.uv[k * 2 + 1] - (120 - z) / 240) > 1e-5) uvOff++;
  }
  assert(!inside, inside + ' triangles inside the pond');
  assert(!offPlane && !uvOff, offPlane + ' vertices off the ground, ' + uvOff + ' with a wrong uv');
  /* far from the pond nothing changed: the same triangles, the same vertices */
  const far = (I, P) => { const s = new Set(); for (let t = 0; t < I.length; t += 3) { const v = [I[t], I[t + 1], I[t + 2]];
    const cx = v.reduce((q, k) => q + P[k * 3], 0) / 3, cz = v.reduce((q, k) => q + P[k * 3 + 2], 0) / 3;
    if (Math.hypot(cx - h.c[0], cz - h.c[1]) > 80) s.add(v.map(k => P[k * 3].toFixed(3) + ',' + P[k * 3 + 2].toFixed(3)).join(';')); } return s; };
  const f0 = far(idx, pos), f1 = far(out.idx, out.pos);
  assert(f0.size === f1.size && [...f0].every(k => f1.has(k)), 'far triangles untouched: ' + f0.size + ' vs ' + f1.size);
});

test('a hole in the flat ground (?flat): two huge triangles far around the pond are cut too', () => {
  /* the flat plane is one quad 2 km across: no vertex is anywhere near the 132 × 75 m pond */
  const W = 1000, pos = new Float32Array([-W, 0, -W, W, 0, -W, -W, 0, W, W, 0, W]), uv = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]);
  const idx = new Uint32Array([0, 2, 1, 2, 3, 1]);
  const a = 128.9 * Math.PI / 180, h = {c: [37.5, -12.25], u: [Math.sin(a), -Math.cos(a)], box: [-65.958, 65.958, -96.958, -22.042]};
  const out = K.terrHole(pos, uv, idx, [h]);
  const area = (I, P) => { let s = 0; for (let t = 0; t < I.length; t += 3) { const [p, q, r] = [I[t], I[t + 1], I[t + 2]].map(v => [P[v * 3], P[v * 3 + 2]]);
    s += ((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) / 2; } return s; };
  const hole = (h.box[1] - h.box[0]) * (h.box[3] - h.box[2]);
  assert(Math.abs(Math.abs(area(idx, pos)) - Math.abs(area(out.idx, out.pos)) - hole) < 0.05, 'the pond is cut out of the big plane');
  let inside = 0;
  for (let t = 0; t < out.idx.length; t += 3) {
    const v = [out.idx[t], out.idx[t + 1], out.idx[t + 2]], cx = v.reduce((s, k) => s + out.pos[k * 3], 0) / 3, cz = v.reduce((s, k) => s + out.pos[k * 3 + 2], 0) / 3;
    const dx = cx - h.c[0], dz = cz - h.c[1], lx = dx * h.u[0] + dz * h.u[1], lz = -dx * h.u[1] + dz * h.u[0];
    if (lx > h.box[0] + 1e-3 && lx < h.box[1] - 1e-3 && lz > h.box[2] + 1e-3 && lz < h.box[3] - 1e-3) inside++;
  }
  assert(!inside, inside + ' triangles inside the pond');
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

test('real layer: the ponds of the Zolotoy Rozhok at its mouth are at the level of the Yauza — no step of water where they meet', () => {
  const [lat0, lon0] = warp.toMap(880, 1120), kx = 111320 * Math.cos(lat0 * Math.PI / 180), kz = 110574;
  const P = (u, v) => { const q = warp.toMap(u, v); return [(q[1] - lon0) * kx, -(q[0] - lat0) * kz]; };
  const ringXZ = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(P(r[i], r[i + 1])); return o; };
  const pts = ringXZ(K.YAUZA_AXIS), wa = merged.areas.filter(a => a.k === 'w').map(a => ({id: a.id, ring: ringXZ(a.rings[0]), holes: a.rings.slice(1).map(ringXZ)}));
  /* on the made-up plateau and on a ground that rises from the Yauza by 22 m */
  for (const base of [null, (x, z) => 2 + 22 * (1 - Math.exp(-K.tLine(pts, x, z).d / 260))]) {
    const axR = K.terrAxis(pts, base), h = K.terrHydrology(axR, [], wa, (x, z) => K.terrRegional(axR, x, z)[0]);
    assert.strictEqual(h.wa.umxyz626rlam6, h.wa.umxuxx6df13q2);
    assert(wa.filter(a => h.yauza[a.id]).length < 7, 'the ponds of Lefortovo and of the sloboda keep their own levels');
  }
});

/* ---- real heights (SRTM tiles) */
test('terrDown: never rises, keeps the sum, leaves a falling row alone, pools a rise with its neighbours', () => {
  const a = [5, 3, 4, 2, 6, 1], b = K.terrDown(a);
  assert.deepStrictEqual(b, [5, 3.75, 3.75, 3.75, 3.75, 1]);
  const f = [9, 7, 7, 2, -1];
  assert.deepStrictEqual(K.terrDown(f), f);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < 50; t++) {
    const r = Array.from({length: 40}, (_, i) => 30 - 0.4 * i + 3 * rnd()), d = K.terrDown(r);
    for (let i = 1; i < d.length; i++) assert(d[i] <= d[i - 1] + 1e-9, 'falls');
    assert(Math.abs(d.reduce((s, v) => s + v, 0) - r.reduce((s, v) => s + v, 0)) < 1e-6, 'keeps the sum');
    /* the least squares: no better falling row nearby (a nudge of one pooled block keeps it falling only if it is not optimal) */
    const err = q => q.reduce((s, v, i) => s + (v - r[i]) ** 2, 0), cm = r.map((v, i) => Math.min(...r.slice(0, i + 1)));
    assert(err(d) <= err(cm) + 1e-9, 'no worse than the running minimum');
  }
});

test('terrDemClean: roofs (a 3-pixel block) go, a wide hill and a narrow valley stay, holes are filled from neighbours', () => {
  const w = 60, h = 50, plane = (x, y) => 140 + 0.2 * x - 0.1 * y, src = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = plane(x, y);
    if (x >= 10 && x < 13 && y >= 10 && y < 13) v += 12;                                   /* a block of houses */
    v += 6 * Math.exp(-((x - 40) ** 2 + (y - 15) ** 2) / (2 * 7 * 7));                   /* a hill ~300 m across */
    if (Math.abs(x - 30) <= 1 && y >= 28) v -= 4;                                          /* a valley 3 pixels wide */
    src[y * w + x] = v;
  }
  src[45 * w + 8] = -32768; src[45 * w + 9] = -32768;                                     /* holes */
  const m = K.terrDemClean(src, w, h, 2, 1.4), at = (x, y) => m[y * w + x];
  assert(Math.abs(at(11, 11) - plane(11, 11)) < 0.6, 'the block is gone: ' + (at(11, 11) - plane(11, 11)).toFixed(2));
  assert(at(40, 15) - plane(40, 15) > 4.5, 'the hill stays: ' + (at(40, 15) - plane(40, 15)).toFixed(2));
  assert(plane(30, 40) - at(30, 40) > 2, 'the valley stays: ' + (plane(30, 40) - at(30, 40)).toFixed(2));
  assert(Math.abs(at(8, 45) - plane(8, 45)) < 0.6 && Math.abs(at(9, 45) - plane(9, 45)) < 0.6, 'the holes are filled');
  assert(Math.abs(at(52, 30) - plane(52, 30)) < 0.3, 'a plain slope is kept as it is');
  assert.strictEqual(src[45 * w + 8], -32768, 'the source is not changed');
});

test('terrDemSampler: the middle of a mosaic pixel gives that pixel, between pixels — the mean', () => {
  const z = 12, x0 = 2475, y0 = 1279, w = 512, h = 256, m = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = x + 1000 * y;
  const at = K.terrDemSampler(m, w, h, z, x0, y0), S = 256 * 2 ** z;
  const ll = (px, py) => {                                       /* mosaic pixel coordinates → [lat, lon] */
    const X = x0 * 256 + px, Y = y0 * 256 + py;
    return [Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / S))) * 180 / Math.PI, X / S * 360 - 180];
  };
  for (const [px, py] of [[10, 20], [300, 100], [511, 255], [0, 0]]) {
    const v = at(...ll(px + 0.5, py + 0.5));
    assert(Math.abs(v - (px + 1000 * py)) < 0.01, px + ',' + py + ': ' + v);
  }
  const v = at(...ll(301, 101));                                  /* the corner of four pixels */
  assert(Math.abs(v - (300.5 + 1000 * 100.5)) < 0.05, 'bilinear: ' + v);
  const [la, lo] = ll(300.5, 100.5);
  assert(la > 55.7 && la < 55.85 && lo > 37.55 && lo < 37.8, 'these tiles are over Moscow by the sloboda: ' + la + ', ' + lo);
});

{
  /* a real-like ground: the land falls to the south (2 m per km) and rises from the Yauza (3 cm per metre);
     a ridge 4 m high crosses the river at x = 300, a hump lies on the Yauza at z = 300 */
  const base = (x, z) => 4 - 0.002 * z + 0.03 * Math.abs(x) + 4 * Math.exp(-(((x - 300) / 40) ** 2)) + 2 * Math.exp(-(((z - 300) / 50) ** 2) - (x / 50) ** 2);
  const axB = K.terrAxis([[0, -900], [0, -600], [0, -300], [0, 0], [0, 300], [0, 600], [0, 900]], base);
  const regB = (x, z) => K.terrRegional(axB, x, z)[0];
  const hydB = K.terrHydrology(axB, streams, waters, regB);
  test('real ground: the Yauza falls downstream through a hump, its level is the low ground beside it', () => {
    for (let i = 1; i < axB.lev.length; i++) assert(axB.lev[i] <= axB.lev[i - 1] + 1e-9, 'the Yauza never rises downstream');
    axB.pts.forEach((p, i) => assert(axB.lev[i] <= base(p[0], p[1]) + 1e-9, 'the water is not above the ground by the axis'));
    assert(Math.abs(K.terrAxisAt(axB, 0, -900)[1] - axB.lev[0]) < 1e-9 && K.terrAxisAt(axB, 100, 0)[0] === 100, 'level and distance by the axis');
    assert.strictEqual(regB(250, -400), base(250, -400), 'the land is the real ground');
  });
  test('real ground: streams are laid into it — they climb upstream, stay under the ground, cut through the ridge', () => {
    for (const s of streams) {
      assert(climbs(hydB.st[s.id], hydB.mouth[s.id]), s.id + ': the level never falls upstream');
      const L = hydB.st[s.id], inc = K.TERR.inc(s.w);
      s.pts.forEach((p, i) => { if (!K.tInArea(pond, p[0], p[1])) assert(L[i] <= base(p[0], p[1]) - inc + 1e-6 || i === hydB.mouth[s.id], s.id + ': under its land'); });
    }
    assert.strictEqual(hydB.mouth.R, river.pts.length - 1, 'the river still falls into the Yauza');
    const rasB = K.terrRaster(axB, streams, waters, hydB, half, cell, [0, 0]);
    const X = K.terrGrid(half, 1.5, 130), G = K.terrSurface(X, K.terrHeights(rasB, X, streams, waters, hydB));
    for (const s of streams) {
      const r = underWater(G, s, hydB.st[s.id], half);
      assert(r.n > 20 && r.dry === 0, s.id + ': dry ' + r.dry + ' of ' + r.n);
    }
    assert(G(300, 2) < base(300, 2) - 3, 'the river cuts through the ridge: ' + (base(300, 2) - G(300, 2)).toFixed(2));
    /* far from water the ground is the real one, with no made-up hills */
    for (const [x, z] of [[-400, 450], [-300, -350], [450, -400], [-450, 0]]) {
      const c = Math.round((z - rasB.x0) / cell) * rasB.n + Math.round((x - rasB.x0) / cell);
      assert(Math.abs(rasB.h[c] - base(x, z)) < 0.05, x + ',' + z + ': ' + rasB.h[c].toFixed(2) + ' vs ' + base(x, z).toFixed(2));
    }
  });
}

test('real ground lower than the water (a cut of our time): the stream runs on a bank with sloping sides, not on a wall', () => {
  const base = (x, z) => 3 + 0.03 * Math.abs(x) - 12 * Math.exp(-((x - 300) ** 2 + z * z) / (80 * 80));
  const axC = K.terrAxis([[0, -900], [0, 0], [0, 900]], base), regC = (x, z) => K.terrRegional(axC, x, z)[0];
  const hydC = K.terrHydrology(axC, [river], [yauza], regC), L = hydC.st.R;
  const rasC = K.terrRaster(axC, [river], [yauza], hydC, half, cell, [0, 0]);
  const X = K.terrGrid(half, 1.5, 130), G = K.terrSurface(X, K.terrHeights(rasC, X, [river], [yauza], hydC));
  const lev = x => { const n = K.tLine(river.pts, x, 0); return L[n.i] + (L[n.i + 1] - L[n.i]) * n.t; };
  assert(lev(300) > base(300, 0) + 2, 'here the water is above the ground: ' + lev(300).toFixed(2) + ' vs ' + base(300, 0).toFixed(2));
  assert(underWater(G, river, L, half).dry === 0, 'the riverbed is under the water');
  for (const side of [1, -1]) {
    const z = side * (river.w / 2 + 1);
    assert(G(300, z) >= lev(300) + 0.05, 'the bank by the water is above it: ' + (G(300, z) - lev(300)).toFixed(2));
    const z8 = side * (river.w / 2 + 8);
    assert(G(300, z8) <= lev(300) - 1.5 && G(300, z8) >= base(300, z8) - 0.3, 'the side slopes down to the ground: ' + (G(300, z8) - lev(300)).toFixed(2));
  }
});

console.log(failures ? '\n' + failures + ' failed' : '\nall passed');
process.exit(failures ? 1 : 0);
