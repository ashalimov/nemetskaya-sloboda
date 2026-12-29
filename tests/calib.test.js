// Unit tests for the plan-warp maths in index.html (the MATH-BEGIN … MATH-END block).
// Usage: node tests/calib.test.js index.html
const fs = require('fs');
const assert = require('assert');

const html = fs.readFileSync(process.argv[2], 'utf8');
const math = html.slice(html.indexOf('/* MATH-BEGIN'), html.indexOf('/* MATH-END */'));
const EXPORTS = 'return {PLAN, BASE_PAIRS, merc, unmerc, GROUND, baseFwd, buildWarp, cleanPairs, pairsText, parsePairs, TRIS};';
// General tests run without the baked-in pairs; the last tests check those separately.
const EMPTY = math.replace(/const BASE_PAIRS = \[[\s\S]*?\];/, 'const BASE_PAIRS = [];');
assert(EMPTY !== math || /const BASE_PAIRS = \[\];/.test(math), 'BASE_PAIRS block not found');
const load = (code = EMPTY) => new Function('"use strict";\n' + code + '\n' + EXPORTS)();
const M = load();
const {PLAN, merc, unmerc, GROUND, baseFwd, buildWarp, cleanPairs, pairsText, parsePairs} = M;

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log('ok   ', name); }
  catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); }
};
// ground distance in metres between [lat, lon] points (equirectangular is fine at this scale)
const dist = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * Math.cos(a[0] * Math.PI / 180));
const toLL = (u, v) => unmerc(...baseFwd(u, v));
// deterministic pseudo-random
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

test('merc/unmerc round trip', () => {
  for (const [lat, lon] of [[55.7679, 37.6856], [55.744, 37.63], [55.782, 37.715]]) {
    const [a, b] = unmerc(...merc(lat, lon));
    assert(Math.abs(a - lat) < 1e-10 && Math.abs(b - lon) < 1e-10, `${a},${b}`);
  }
});

test('base mapping matches the old imageOverlay bounds', () => {
  const nw = toLL(0, 0), se = toLL(PLAN.w, PLAN.h);
  assert(Math.abs(nw[0] - PLAN.north) < 1e-9 && Math.abs(nw[1] - PLAN.west) < 1e-9);
  assert(Math.abs(se[0] - PLAN.south) < 1e-9 && Math.abs(se[1] - PLAN.east) < 1e-9);
});

test('no pairs: identity warp, affine flag, exact inverse', () => {
  const w = buildWarp([]);
  assert.strictEqual(w.mesh.affine, true);
  assert.strictEqual(w.before, 0);
  assert.strictEqual(w.after, 0);
  for (let i = 0; i < 50; i++) {
    const u = rnd() * PLAN.w, v = rnd() * PLAN.h;
    const ll = w.toMap(u, v);
    assert(dist(ll, toLL(u, v)) < 0.01, 'toMap differs from base');
    const back = w.toPlan(...ll);
    assert(back && Math.hypot(back[0] - u, back[1] - v) < 1e-6, 'inverse failed');
  }
  assert.strictEqual(w.toPlan(55.70, 37.60), null, 'outside the plan should be null');
});

test('one pair: the marked place moves onto its target, far places barely move', () => {
  const u = 1000, v = 700, src = toLL(u, v);
  const target = [src[0] + 0.0004, src[1] - 0.0006];          // ~55 m away
  const w = buildWarp([[u, v, ...target]]);
  const got = w.toMap(u, v);
  const d0 = dist(src, target), d1 = dist(got, target);
  console.log(`      shift ${d0.toFixed(1)} m → residual ${d1.toFixed(1)} m; reported before ${w.before.toFixed(1)} after ${w.after.toFixed(1)}`);
  assert(d1 < 0.08 * d0, 'residual too large');
  assert(Math.abs(w.before - d0) < 0.5, 'before stat wrong');
  const far = w.toMap(100, 100);                                 // ~3.5 km away
  assert(dist(far, toLL(100, 100)) < 0.15 * d0, 'far point moved too much');
  const back = w.toPlan(...got);
  assert(back && Math.hypot(back[0] - u, back[1] - v) < 0.5, 'inverse of the moved point');
});

test('synthetic distortion: 10 pairs make the plan much closer to the truth', () => {
  // "truth": the plan is off by a rotation of 1.2°, a 45 m shift and a 15 m wave
  const c = baseFwd(1100, 650);
  const truth = (u, v) => {
    const [x, y] = baseFwd(u, v), a = 1.2 * Math.PI / 180;
    const rx = c[0] + Math.cos(a) * (x - c[0]) - Math.sin(a) * (y - c[1]);
    const ry = c[1] + Math.sin(a) * (x - c[0]) + Math.cos(a) * (y - c[1]);
    const wave = 15 / GROUND * Math.sin((x - c[0]) / (2000 / GROUND) * 2 * Math.PI);
    return unmerc(rx + 30 / GROUND, ry + 34 / GROUND + wave);
  };
  const pairs = [];
  for (let i = 0; i < 10; i++) {
    const u = 850 + rnd() * 500, v = 450 + rnd() * 400;          // Sloboda area, ~1.5 × 1.2 km
    pairs.push([u, v, ...truth(u, v)]);
  }
  const t0 = Date.now(), w = buildWarp(pairs), ms = Date.now() - t0;
  let before = 0, after = 0, n = 0;
  for (let i = 0; i < 200; i++) {
    const u = 900 + rnd() * 400, v = 500 + rnd() * 300;          // inside the marked area
    before += dist(toLL(u, v), truth(u, v));
    after += dist(w.toMap(u, v), truth(u, v));
    n++;
  }
  console.log(`      between marks: ${(before / n).toFixed(1)} m → ${(after / n).toFixed(1)} m; at marks ${w.before.toFixed(1)} → ${w.after.toFixed(1)} m; λ=${w.lambda}; ${ms} ms`);
  assert(after < 0.35 * before, 'correction did not help enough');
  assert(w.mesh.ok, 'mesh folded');
});

test('contradicting pairs do not fold the plan', () => {
  const a = toLL(1000, 700), b = toLL(1007, 700);               // ~20 m apart on the plan
  const pairs = [[1000, 700, a[0] + 0.0008, a[1]], [1007, 700, b[0] - 0.0008, b[1]]];   // pulled ±90 m in opposite directions
  const w = buildWarp(pairs);
  console.log(`      λ grew to ${w.lambda}; at marks ${w.before.toFixed(0)} → ${w.after.toFixed(0)} m`);
  assert(w.mesh.ok, 'mesh folded');
  let worst = 0;
  for (let i = 0; i < 400; i++) {                                  // 250–700 m away from the conflict
    const ang = rnd() * 2 * Math.PI, r = (250 + rnd() * 450) / 3.0;
    const u = 1003 + r * Math.cos(ang), v = 700 + r * Math.sin(ang);
    worst = Math.max(worst, dist(w.toMap(u, v), toLL(u, v)));
  }
  console.log(`      largest side effect 250–700 m away: ${worst.toFixed(1)} m`);
  assert(worst < 15, 'conflict bulges the plan far away');
  for (let i = 0; i < 100; i++) {
    const u = 900 + rnd() * 200, v = 600 + rnd() * 200;
    const back = w.toPlan(...w.toMap(u, v));
    assert(back && Math.hypot(back[0] - u, back[1] - v) < 0.5, 'inverse failed near the conflict');
  }
});

test('noisy but consistent pairs: smoothing follows the data (average of 8 draws)', () => {
  const shift = [0.00035, -0.0005];                                 // ~45 m common shift, ±8 m noise
  let total = 0, lambdas = [];
  for (let draw = 0; draw < 8; draw++) {
    const pairs = [];
    for (let i = 0; i < 8; i++) {
      const u = 850 + rnd() * 500, v = 450 + rnd() * 400, ll = toLL(u, v);
      pairs.push([u, v, ll[0] + shift[0] + (rnd() - 0.5) * 0.00015, ll[1] + shift[1] + (rnd() - 0.5) * 0.00025]);
    }
    const w = buildWarp(pairs);
    lambdas.push(w.lambda);
    let err = 0;
    for (let i = 0; i < 100; i++) {
      const u = 900 + rnd() * 400, v = 500 + rnd() * 300, ll = toLL(u, v);
      err += dist(w.toMap(u, v), [ll[0] + shift[0], ll[1] + shift[1]]) / 100;
    }
    total += err / 8;
  }
  console.log(`      λ chosen: ${lambdas.join(', ')}; true shift recovered to ${total.toFixed(1)} m between marks`);
  assert(total < 8);
});

test('small nudges of the displayed plan are followed closely', () => {
  const mpp = 156543.03392 * Math.cos(55.767 * Math.PI / 180) / 2 ** 17;
  const move = ([lat, lon], dx, dy) => [lat - dy * mpp / 111195, lon + dx * mpp / (111195 * Math.cos(lat * Math.PI / 180))];
  let pairs = [], w = buildWarp([]);
  for (const [dx, dy] of [[0, 0], [300, 0], [-150, 250]]) {
    const c = move([55.7670, 37.6860], dx, dy), uv = w.toPlan(...c), t = move(c, 12, -9);
    pairs.push([uv[0], uv[1], t[0], t[1]]);
    w = buildWarp(pairs);
  }
  const worst = Math.max(...w.gaps.map(g => g[1]));
  console.log(`      λ=${w.lambda}; largest gap at the marks ${worst.toFixed(1)} m`);
  assert(worst < 4);
});

test('one wrong pair among good ones stays visible instead of dragging the plan', () => {
  const pairs = [], shift = [0.00035, -0.0005];
  for (let i = 0; i < 7; i++) {
    const u = 850 + rnd() * 500, v = 450 + rnd() * 400, ll = toLL(u, v);
    pairs.push([u, v, ll[0] + shift[0], ll[1] + shift[1]]);
  }
  const ll = toLL(1100, 650);
  pairs.push([1100, 650, ll[0] - 0.002, ll[1] + 0.002]);             // ~250 m the wrong way
  const w = buildWarp(pairs);
  const wrongResidual = dist(w.toMap(1100, 650), [ll[0] - 0.002, ll[1] + 0.002]);
  const good = Math.max(...w.gaps.slice(0, 7).map(g => g[1]));
  console.log(`      λ=${w.lambda}; the wrong pair keeps a ${wrongResidual.toFixed(0)} m gap (flagged), good pairs within ${good.toFixed(1)} m`);
  assert(w.mesh.ok);
  assert(wrongResidual > 150, 'the wrong pair should stand out');
  assert.deepStrictEqual(w.skip, [false, false, false, false, false, false, false, true]);
  assert(good < 5, 'good pairs should still fit');
});

test('40 pairs still build quickly', () => {
  const pairs = [];
  for (let i = 0; i < 40; i++) {
    const u = 300 + rnd() * 1200, v = 200 + rnd() * 1000, ll = toLL(u, v);
    pairs.push([u, v, ll[0] + (rnd() - 0.5) * 0.001, ll[1] + (rnd() - 0.5) * 0.0015]);
  }
  const t0 = Date.now(), w = buildWarp(pairs), ms = Date.now() - t0;
  console.log(`      ${ms} ms, λ=${w.lambda}, ${w.before.toFixed(0)} → ${w.after.toFixed(0)} m`);
  assert(ms < 300, 'too slow');
  assert(w.mesh.ok);
});

test('export text round-trips and ignores junk', () => {
  const list = [[812.4, 655, 55.76788, 37.68562], [1000.1, 700.9, 55.766123, 37.689001]];
  const text = pairsText(list);
  assert(!text.split('\n')[0].includes(';'), 'header must not contain ";"');
  assert.deepStrictEqual(parsePairs(text), list);
  assert.deepStrictEqual(parsePairs('мусор\n1;2;3\n' + text + '\n\n9999;1;55.76;37.68\n1;1;40;37'), list);
  assert.deepStrictEqual(cleanPairs([[1, 2, 55.76, 37.68], [1, 2, NaN, 37.68], 'x', [1, 2, 3]]), [[1, 2, 55.76, 37.68]]);
  assert.deepStrictEqual(cleanPairs(null), []);
});

test('pairs already baked into BASE_PAIRS are dropped from local storage', () => {
  const M2 = load(EMPTY.replace('const BASE_PAIRS = [];', 'const BASE_PAIRS = [[812.4, 655, 55.76788, 37.68562]];'));
  assert.deepStrictEqual(M2.cleanPairs([[812.4, 655, 55.76788, 37.68562], [900, 655, 55.76788, 37.68562]]), [[900, 655, 55.76788, 37.68562]]);
  const w = M2.buildWarp(M2.BASE_PAIRS);
  assert(w.mesh.affine === false && w.before > 0);
});

test('baked-in pairs: valid, fit closely, and a browser holding the same pairs drops its copies', () => {
  const R = load(math);
  const base = R.BASE_PAIRS;
  const ok = base.filter(p => p.length === 4 && p.every(Number.isFinite) && p[0] >= 0 && p[0] <= R.PLAN.w && p[1] >= 0 && p[1] <= R.PLAN.h);
  assert.strictEqual(ok.length, base.length, 'some baked pairs are invalid');
  const t0 = Date.now(), w = R.buildWarp(base), ms = Date.now() - t0;
  const gaps = w.gaps.map(g => g[1]);
  console.log(`      ${base.length} pairs: ${w.before.toFixed(0)} → ${w.after.toFixed(1)} m at the marks (worst ${Math.max(...gaps).toFixed(1)} m), λ=${w.lambda}, skipped ${w.skip.filter(Boolean).length}, ${ms} ms`);
  assert(w.mesh.ok && !w.mesh.affine);
  assert(w.after < 6, 'baked pairs fit too loosely');
  assert.deepStrictEqual(R.cleanPairs(base.map(p => p.slice())), [], 'local copies of baked pairs must be dropped');
  assert.deepStrictEqual(R.cleanPairs(R.parsePairs(R.pairsText(base)).concat([[100, 100, 55.77, 37.66]])).length, 0 + 1);
});

test('the Upper Garden lies straight: a rectangle, the avenue goes on along the axis of the palace, small bends of the plan stay; own pairs still work there', () => {
  const R = load(math), w = R.buildWarp(R.BASE_PAIRS), L = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'layer1739.json'), 'utf8'));
  const half = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push([r[i] / 2, r[i + 1] / 2]); return o; };
  const xz = ([u, v]) => { const ll = w.toMap(u, v); return [(ll[1] - 37.7) * 62624, -(ll[0] - 55.76) * 110574]; }, len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const C = half(L.garden.lawns[0][0]).map(xz), side = C.map((p, i) => len(p, C[(i + 1) % 4]));
  C.forEach((p, i) => {
    const a = C[(i + 3) % 4], b = C[(i + 1) % 4], ang = Math.acos(((a[0] - p[0]) * (b[0] - p[0]) + (a[1] - p[1]) * (b[1] - p[1])) / len(a, p) / len(b, p)) * 180 / Math.PI;
    assert(Math.abs(ang - 90) < 1, 'corner ' + i + ': ' + ang.toFixed(1) + '°');
  });
  assert(Math.abs(side[0] / side[2] - 1) < 0.01 && Math.abs(side[1] / side[3] - 1) < 0.01, 'sides ' + side.map(x => x.toFixed(0)));
  const main = L.s.filter(s => s[1] === 'Главная аллея').flatMap(s => half(s[2])).map(xz).sort((a, b) => a[0] - b[0]), A = main[0], B = main[main.length - 1], l = len(A, B);
  const off = Math.max(...main.map(p => Math.abs((p[0] - A[0]) * (B[1] - A[1]) - (p[1] - A[1]) * (B[0] - A[0])) / l));
  assert(l > 1300 && off < 2, `main avenue ${l.toFixed(0)} m, off its line by ${off.toFixed(1)} m`);
  const P = [1394.6193, 713.3607], Q = [1380.9194, 738.9952], c = xz(P), q = xz(Q), n = len(c, q), ax = [(q[0] - c[0]) / n, (q[1] - c[1]) / n];      // the Summer palace: its middle and a point on its long axis
  main.forEach(p => assert(Math.abs((p[0] - c[0]) * ax[0] + (p[1] - c[1]) * ax[1]) < 4, 'the avenue leaves the axis of the palace'));
  assert(w.mesh.ok, 'the plan is not folded');
  const u = 1700, v = 850, was = w.toMap(u, v), to = [was[0] + 0.0002, was[1] + 0.0003], w2 = R.buildWarp(R.BASE_PAIRS.concat([[u, v, ...to]])), got = w2.toMap(u, v);
  assert(dist(got, to) < dist(was, to) * 0.35, 'an own pair in the garden: ' + dist(got, to).toFixed(1) + ' of ' + dist(was, to).toFixed(1) + ' m');
});

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
