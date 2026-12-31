/* The roads of the settlement and the cards of the catalogue: node tests/roads.test.js (from the site root).
   Roads: the closer to Nemetskaya street, the better the paving; water is crossed only by bridges. Cards: every kind has a sketch, sources and a text. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), layer = JSON.parse(fs.readFileSync(path.join(root, 'layer1739.json'), 'utf8'));
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + 1);
  assert(i >= 0 && j > i, start);
  return html.slice(i, j);
}
const lib = new Function('FILE', section('/* MATH-BEGIN', '/* MATH-END') + section('/* LAYER-BEGIN', '/* LAYER-END') + section('/* YARDS-BEGIN', '/* YARDS-END') + section('const MODELS =', 'const maybeOff =') +
  section('const ATLAS_SRC = {', 'const link = k =>') + section('const ROAD_RU =', 'const ROAD_TEXT') + `
  const warp = buildWarp(BASE_PAIRS), file = parseLayerFile(FILE), merged = mergeLayer(file, noEdits(), 'all');
  return {warp, file, merged, env: yardEnv(merged, MODELS.filter(M => !M.maybe), warp), ROADS, ROAD_W, ROAD_RU, YARDS, YARD_STREETS, ATLAS_SRC, ATLAS_YARD, ATLAS_ROAD, ATLAS_MARKET, ATLAS_BATH, ALBUM, ySeg, yIn};`)(layer);
const {env, file, merged, ROADS, ROAD_W, YARDS, ySeg, yIn} = lib;
let failed = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n     ', e.message); } };
const len = pts => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const every = (pts, step, fn) => pts.slice(1).forEach((p, i) => { const q = pts[i], l = Math.hypot(p[0] - q[0], p[1] - q[1]), n = Math.max(1, Math.ceil(l / step)); for (let k = 0; k < n; k++) fn([q[0] + (p[0] - q[0]) * (k + 0.5) / n, q[1] + (p[1] - q[1]) * (k + 0.5) / n], l / n); });
const streets = merged.streets.map((s, i) => Object.assign({}, s, {m: env.roads[i].pts}));
const main = env.P(1040, 520);                                     /* the middle of Nemetskaya street */

test('streets of the file: ids are unique, a known kind of road, a sensible width', () => {
  assert.equal(new Set(layer.s.map(s => s[0])).size, layer.s.length);
  layer.s.forEach(s => { if (s[3]) assert(ROADS.includes(s[3]), s[0] + ' ' + s[3]); if (s[4]) assert(s[4] >= 2 && s[4] <= (s[3] === 'sand' ? 30 : 12), s[0] + ' ' + s[4]); });      /* garden avenues are wide */
  assert(layer.s.length > 90, layer.s.length + ' streets');
  ROADS.forEach(r => assert(merged.streets.some(s => s.r === r), 'no road of this kind: ' + r));
});

test('the better road is nearer to Nemetskaya street: stone, then timber, then earth with footways, then mud', () => {
  const drive = ['smyaqrdqk07o1', 'smyaqy1ivberk'];                    /* the cobbled drive to the estate in the meadows: drawn by the owner of the site, not by this rule */
  const mean = kinds => { let d = 0, l = 0; streets.filter(s => kinds.includes(s.r) && !drive.includes(s.id)).forEach(s => every(s.m, 20, (p, w) => { d += Math.hypot(p[0] - main[0], p[1] - main[1]) * w; l += w; })); return d / l; };
  const a = mean(['stone']), b = mean(['logs', 'planks', 'split']), c = mean(['walks']), d = mean(['earth']), e = mean(['mud']);
  assert(a < b && b < d && c < d && d < e, [a, b, c, d, e].map(Math.round).join(' '));
  const km = k => streets.filter(s => s.r === k).reduce((s, x) => s + len(x.m), 0) / 1000;
  assert(km('stone') > 1 && km('stone') < 4 && km('mud') > km('earth') && km('earth') > km('stone'), ROADS.map(k => k + ' ' + km(k).toFixed(1)).join(', '));
  const nem = merged.streets.filter(s => /Немецкая/.test(s.n));
  assert(nem.length && nem.some(s => s.r === 'stone'), 'Nemetskaya street is of stone');
});

test('streets do not run in water: rivers, brooks and ponds are crossed at bridges', () => {
  const bridges = merged.bridges.map(b => { const p = []; for (let i = 0; i < b.p.length; i += 2) p.push(env.P(b.p[i], b.p[i + 1])); return p; }), bad = [];
  const onBridge = p => bridges.some(b => b.some((q, i) => i > 0 && ySeg(p[0], p[1], b[i - 1], q) < 9));
  streets.forEach(s => every(s.m, 2, p => {
    if (onBridge(p)) return;
    const a = env.top(p[0], p[1]);
    if (a && a.f.k === 'w') bad.push(s.id + ' in ' + a.f.id);
    const r = env.streams.find(o => o.pts.some((q, i) => i > 0 && ySeg(p[0], p[1], o.pts[i - 1], q) < (s.r === 'sand' ? o.w / 2 : o.w)));      /* a garden path may go along the very bank */
    if (r) bad.push(s.id + ' in a stream');
  }));
  assert.deepEqual([...new Set(bad)], []);
});

test('streets keep off the houses of the 3D models and off churchyards', () => {
  const bad = [];
  env.keep.forEach(k => (k.M.foot || []).forEach(f => {
    const c = env.P(k.M.at[0], k.M.at[1]), q = env.P(k.M.to[0], k.M.to[1]), l = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, u = [(q[0] - c[0]) / l, (q[1] - c[1]) / l];
    streets.filter(s => /^rd/.test(s.id)).forEach(s => every(s.m, 3, p => { const x = (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1], z = (p[1] - c[1]) * u[0] - (p[0] - c[0]) * u[1]; if (x > f[0] && x < f[1] && z > f[2] && z < f[3]) bad.push(s.id + ' through ' + k.M.id); }));
  }));
  assert.deepEqual([...new Set(bad)], []);
});

test('in 3D two streets of one kind that meet end to end are one ribbon; of three the straighter two', () => {
  const joinRoads = new Function(section('  function joinRoads(list) {', '  /* Растр земли:') + 'return joinRoads;')();
  const q = (r, ...pts) => ({r, w: 5, pts}), n = L => L.map(x => x.pts.length).sort().join();
  assert.equal(n(joinRoads([q('stone', [0, 0], [50, 0]), q('stone', [50, 0], [50, 40])])), '3');                       // a corner
  assert.equal(n(joinRoads([q('stone', [0, 0], [50, 0]), q('logs', [50, 0], [50, 40])])), '2,2');                      // another paving
  const three = joinRoads([q('mud', [0, 0], [50, 0]), q('mud', [50, 0], [50, 40]), q('mud', [100, 2], [50, 0])]);
  assert.equal(n(three), '2,3');
  assert.deepEqual(three.find(x => x.pts.length === 3).pts.map(p => p[0]).sort((a, b) => a - b), [0, 50, 100]);
  const file3 = joinRoads(env.roads.map((s, i) => ({r: merged.streets[i].r, w: merged.streets[i].w, pts: s.pts})));
  assert(file3.length < env.roads.length && Math.abs(file3.reduce((s, x) => s + len(x.pts), 0) - env.roads.reduce((s, x) => s + len(x.pts), 0)) < 30);
});

test('cards: every numbered yard, every road and every market has a text, sources and its sketches on disk', () => {
  const src = list => { assert(list.length > 0); list.forEach(s => assert(lib.ATLAS_SRC[s] && /^https:/.test(lib.ATLAS_SRC[s][1]), 'no source: ' + s)); };
  Object.keys(YARDS).filter(k => YARDS[k].no).forEach(k => {
    const D = lib.ATLAS_YARD[k];
    assert(D && D.lay.length > 20, 'no card: ' + k);
    src(D.src);
    for (let i = 1; i <= (D.n || 2); i++) assert(fs.existsSync(path.join(root, `docs/dvory/img/${String(YARDS[k].no).padStart(2, '0')}-${i}.jpg`)), `${k}: no sketch ${i}`);
  });
  ROADS.filter(r => r !== 'sand').forEach(r => { const D = lib.ATLAS_ROAD[r];      /* the garden avenue is not from the catalogue */
    assert(D && lib.ROAD_RU[r], 'no card: ' + r); src(D.src); assert(fs.existsSync(path.join(root, `docs/dorogi/img/${D.img}.jpg`)), r); });
  Object.entries(lib.ATLAS_MARKET).forEach(([id, M]) => { assert(file.areas.some(a => a.id === id && a.k === 't'), id); src(M.src); });
  assert(fs.existsSync(path.join(root, 'docs/dvory/img/market.jpg')));
  assert.equal(Object.keys(lib.ATLAS_BATH).join(), 'a,b,c,d');
  Object.entries(lib.ATLAS_BATH).forEach(([k, D]) => { assert(D.lay.length > 20 && D.hist.length && D.made, 'no card: bath ' + k); src(D.src); D.pics.forEach(([f]) => assert(fs.existsSync(path.join(root, `docs/bani/img/${f}.jpg`)), f)); assert(fs.existsSync(path.join(root, `docs/bani/plan-${k}.svg`)), k); });
  const used = new Set([lib.ATLAS_YARD, lib.ATLAS_ROAD, lib.ATLAS_MARKET, lib.ATLAS_BATH].flatMap(G => Object.values(G)).flatMap(D => D.src).concat('uk1652'));
  assert.deepEqual(Object.keys(lib.ATLAS_SRC).filter(k => !used.has(k)), [], 'sources nobody cites');
});

test('the album: a picture and a thumbnail for every scene, a text, a source, a place on the map; its buttons lead to yards and cards that exist', () => {
  assert(lib.ALBUM.length === 25 && lib.ALBUM.filter(a => a.doc).length === 1);
  lib.ALBUM.forEach((a, i) => {
    const n = String(i).padStart(2, '0');
    ['img', 'mini'].forEach(d => assert(fs.existsSync(path.join(root, `docs/album/${d}/${n}.jpg`)), d + n));
    assert(a.t && a.y && a.where && a.text.length, n); assert(!a.src || /^https:/.test(a.src[1]), n);
    assert(a.ll[0] > 55.755 && a.ll[0] < 55.78 && a.ll[1] > 37.65 && a.ll[1] < 37.7, n + ' ' + a.ll);
    if (a.full) assert(fs.existsSync(path.join(root, a.full)), a.full);
    if (a.atlas) assert(a.atlas === 'pier' || YARDS[a.atlas.replace('yard:', '')], a.atlas);
    if (a.place) assert(html.includes(`{id: '${a.place}'`), a.place);
  });
});

test('what is known of a place stays there: the tobacco rooms by the Upper market (the pharmacy across the square is a model of its own, tests/doma.test.js); a clockmaker and a silversmith in Poslannikov lane; the public bath by the Yauza, the merchant with a bath by the brook', () => {
  const set = html.match(/const YARD_SPOTS = (\[.*?\]);/s);
  const spots = new Function('return ' + set[1])(), M = env.areas.find(a => a.f.id === 'umy041az7jcqt').rings[0];
  const near = p => Math.min(...M.map((q, i) => ySeg(p[0], p[1], q, M[(i + 1) % M.length]))), lane = lib.YARD_STREETS.find(s => s.n === 'Посланников переулок'), way = [];
  for (let i = 0; i < lane.p.length; i += 2) way.push(env.P(lane.p[i], lane.p[i + 1]));
  const edge = (p, pts, shut) => Math.min(...pts.slice(shut ? 0 : 1).map((q, i) => shut ? ySeg(p[0], p[1], q, pts[(i + 1) % pts.length]) : ySeg(p[0], p[1], pts[i], q)));
  const river = p => Math.min(...env.areas.filter(a => a.f.k === 'w').map(a => edge(p, a.rings[0], true))), brook = p => Math.min(...env.streams.map(s => edge(p, s.pts)));
  spots.forEach(o => { const p = env.P(o.p[0], o.p[1]), far = o.k === 'bath' ? river(p) : o.k === 'merchant' ? brook(p) : o.k === 'tobacco' ? near(p) : Math.min(...way.slice(1).map((q, i) => ySeg(p[0], p[1], way[i], q))); assert(YARDS[o.k] && !yIn(M, p[0], p[1]) && far < 45, o.k + ' ' + far.toFixed(0)); });
  assert.deepEqual(spots.map(o => o.k).sort(), ['bath', 'clock', 'goldsmith', 'merchant', 'tobacco', 'tobacco']);
});

console.log(failed ? failed + ' failed' : 'all passed');
process.exitCode = failed ? 1 : 0;
