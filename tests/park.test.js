// The gardens of Lefortovo in two times (park1739.json: around 1724 and around 1739, from the owner's scenes, docs/sady/maket).
// Usage: node tests/park.test.js index.html park1739.json
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(process.argv[2], 'utf8'), J = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')), ROOT = path.dirname(path.resolve(process.argv[2]));
let failures = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); } };
const ring = (r, k = 10, sum = false) => { const P = []; let x = 0, z = 0; for (let i = 0; i < r.length; i += 2) { x = sum ? x + r[i] : r[i]; z = sum ? z + r[i + 1] : r[i + 1]; P.push([x / k, z / k]); } return P; };
const inside = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const area = P => Math.abs(P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const edge = (P, x, z) => Math.min(...P.map((p, i) => { const q = P[(i + 1) % P.length], dx = q[0] - p[0], dz = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t); }));
const flats = s => J.sets[s].flat.map(([k, d, ...rs]) => ({k: J.kinds[k], d, rings: rs.map(r => ring(r, 10, true))}));
const trees = (s, q, ox, oz) => { const b = Buffer.from(s || '', 'base64'), o = []; for (let i = 0; i + 6 < b.length; i += 7) o.push({x: b.readInt16LE(i) / q + ox, z: b.readInt16LE(i + 2) / q + oz, h: b[i + 4] / 10, w: b[i + 5] / 20, t: b[i + 6] & 3, c: b[i + 6] >> 2}); return o; };
const ERAS = ['peter', 'all'], basins = e => J.basins.filter(b => b.s === 'both' || b.s === e), own = e => ['both', e];

test('five sets, known kinds, every outline is closed and has an area', () => {
  assert.deepStrictEqual(Object.keys(J.sets).sort(), ['all', 'both', 'peter', 'y05', 'y39']);
  Object.keys(J.sets).forEach(s => flats(s).forEach(f => { assert(f.k && [0, 1, 2].includes(f.d), s); assert(f.rings.every(r => r.length > 2) && area(f.rings[0]) > 0.2, s + ' ' + f.k + ' ' + f.rings[0].slice(0, 2)); }));
});

test('ponds and channels: convex pieces, each with its 3D model on the site; the octagonal island and its bridge are left to walk on', () => {
  J.basins.forEach(b => {
    const s = b.p.map((p, i) => { const q = b.p[(i + 1) % b.p.length], r = b.p[(i + 2) % b.p.length]; return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]); });
    assert(s.every(v => v > -0.05) || s.every(v => v < 0.05), 'not convex: ' + JSON.stringify(b.p));
    assert(html.includes("{id: '" + b.m + "'"), 'no model ' + b.m);
    assert(fs.existsSync(path.join(ROOT, 'models', b.m + '.glb.gz')), 'no file of ' + b.m);
    assert(['low', 'yard'].includes(b.l) && ['both', 'peter', 'all'].includes(b.s));
  });
  assert.strictEqual(J.basins.filter(b => b.o && b.o.length === 2).length, 1);
});

test('the names of the models in the markup of the page have their files, and no file is left without a name', () => {
  const urls = [...html.matchAll(/url: 'models\/([^']+)'/g)].map(m => m[1].split('?')[0]), have = fs.readdirSync(path.join(ROOT, 'models')).filter(f => /\.glb\.gz$/.test(f));
  assert.deepStrictEqual(urls.filter(u => !have.includes(u)), []);
  assert.deepStrictEqual(have.filter(u => !urls.includes(u)), []);
});

test('five turning bridges: the middle over the water, both ends ashore', () => {
  assert.strictEqual(J.swing.length, 5);
  J.swing.forEach(([c, u]) => {
    const wet = (x, z) => basins('all').some(b => inside(b.p, x, z));
    assert(wet(...c), 'dry ' + c);
    [-6.6, 6.6].forEach(t => assert(!wet(c[0] + u[0] * t, c[1] + u[1] * t), 'end in the water ' + c));
  });
});

test('paths and trees keep out of the water; no two trees on one spot', () => {
  ERAS.forEach(e => {
    const B = basins(e).map(b => b.p), T = own(e).flatMap(s => trees(J.sets[s].trees, 10, 0, 0)), seen = new Set();
    T.forEach(t => { assert(!B.some(p => inside(p, t.x, t.z)), e + ': a tree in the water ' + [t.x, t.z]); const k = Math.round(t.x) + ',' + Math.round(t.z); assert(!seen.has(k), e + ': twice ' + k); seen.add(k); assert(t.h > 1 && t.h < 20 && t.w > 0.3 && t.w < 6, 'size'); });
    flats(e).filter(f => f.k === 'sand' && f.d === 1).forEach(f => f.rings[0].forEach(([x, z]) => B.forEach(p => assert(!inside(p, x, z) || edge(p, x, z) < 0.35, e + ': a path in the water ' + [x, z]))));
  });
});

test('around 1724 there is no palace and no Upper Garden: those trees and beds are only of the later time', () => {
  const U = trees(J.upper, 64, 1650, 850);
  assert.strictEqual(U.length, 7300);
  U.forEach(t => assert(t.x > 1340 && t.x < 2016 && t.z > 560 && t.z < 1160, 'off the sheet ' + [t.x, t.z]));
  assert(trees(J.sets.peter.trees, 10, 0, 0).every(t => t.x < 460), 'trees of 1724 east of the palace');
  assert(!flats('peter').some(f => f.k === 'court'), 'courts of the palaces in 1724');
});

test('every place that answers a tap has its text, and every view its place', () => {
  const say = html.slice(html.indexOf('const PARK_SAY = {'), html.indexOf('const yardModels ='));
  [...new Set(J.hits.map(h => h[0])), 'path', 'lawn'].forEach(id => assert(new RegExp('\\n    ' + id + ': \\[').test(say), 'no text for ' + id));
  const views = [...html.matchAll(/\{id: '(\w+)', n: '[^']+', (?:later: true, )?(?:peter|both|all): \[/g)].map(m => m[1]);
  assert.deepStrictEqual(views, ['all', 'islands', 'house', 'summer', 'winter', 'garden']);
  [...say.matchAll(/', '(\w+)'\]/g)].forEach(m => assert(views.includes(m[1]), 'no view ' + m[1]));
});

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
