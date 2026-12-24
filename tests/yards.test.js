/* Yards of the settlement: node tests/yards.test.js (from the site root). The code is taken from index.html as it is (YARDS-BEGIN … YARDS-END).
   Every quarter is divided into yards, lanes and open plots; the map and the 3D view draw the same yards. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + 1);
  assert(i >= 0 && j > i, start);
  return html.slice(i, j);
}
const lib = new Function('FILE', section('/* MATH-BEGIN', '/* MATH-END') + section('/* LAYER-BEGIN', '/* LAYER-END') + section('/* YARDS-BEGIN', '/* YARDS-END') +
  section('const MODELS =', 'const maybeOff =') + `
  const warp = buildWarp(BASE_PAIRS), file = parseLayerFile(FILE);
  return {warp, MODELS, YARDS, merged: era => mergeLayer(file, noEdits(), era), edited: (e, era) => mergeLayer(file, Object.assign(noEdits(), e), era), yardsOf, yardBuild, yArea, yIn, yBox, ySeg, yOverlap, yRect};`
)(JSON.parse(fs.readFileSync(path.join(root, 'layer1739.json'), 'utf8')));
const {MODELS, YARDS, warp, yardsOf, yardBuild, yArea, yIn, ySeg, yOverlap} = lib;
const models = era => MODELS.filter(M => era === 'all' || !M.later);
const make = era => { const set = yardsOf(lib.merged(era), models(era), warp); set.list.forEach(yardBuild); return set; };
let failed = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n     ', e.message); } };
const t0 = Date.now(), all = make('all'), peter = make('peter'), took = Date.now() - t0;
const lots = all.list.flatMap(q => q.lots.map(l => Object.assign(l, {q}))), items = (l, ...t) => l.items.filter(o => t.includes(o.t));
const mid = cs => [cs.reduce((s, p) => s + p[0], 0) / cs.length, cs.reduce((s, p) => s + p[1], 0) / cs.length];
const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];

test('every settlement quarter is divided, in both times; it takes little time', () => {
  for (const [era, set] of [['all', all], ['peter', peter]]) {
    const want = lib.merged(era).areas.filter(f => f.k === 'v' && !f.own && !f.proj).map(f => f.id);
    assert.deepEqual(set.list.map(q => q.id), want);
  }
  assert(lots.length > 2500 && lots.length < 4200, 'yards: ' + lots.length);
  assert(took < 12000, took + ' ms');
});

test('the same yards every time: the map and the 3D view must agree', () => {
  const flat = set => JSON.stringify(set.list.map(q => [q.id, q.lanes, q.piers, q.lots.map(l => [l.id, l.kind, l.items])]));
  assert.equal(flat(make('all')), flat(all));
});

test('yards, lanes and open plots fill the quarter and do not overlap', () => {
  all.list.forEach(q => {
    const whole = Math.abs(yArea(q.a.rings[0])), kept = q.keep.flatMap(k => k.rects).reduce((s, r) => s + yOverlap(q.a.rings[0], r), 0);
    const sum = q.lots.concat(q.wild).reduce((s, l) => s + Math.abs(yArea(l.ring)), 0) + q.lanes.reduce((s, P) => s + Math.abs(yArea(P)), 0);
    if (whole > 4000) assert(sum < whole * 1.03 && (kept > 0 || sum > whole * 0.55), `${q.id}: ${Math.round(sum)} of ${Math.round(whole)} m²`);
    q.lots.forEach(l => { const c = mid(l.ring); if (yIn(l.ring, c[0], c[1])) assert.equal(q.lots.filter(o => yIn(o.ring, c[0], c[1])).length, 1, l.id); });
  });
});

test('houses and sheds stand inside their own yard and not on each other', () => {
  let n = 0;
  lots.forEach(l => {
    const solid = items(l, 'h', 's', 'o');
    solid.forEach((o, i) => {
      o.cs.forEach(p => assert(yIn(l.ring, p[0], p[1]) || l.ring.some((a, k) => ySeg(p[0], p[1], a, l.ring[(k + 1) % l.ring.length]) < 0.3), `${l.id} ${o.n || 'house'} sticks out`));
      solid.slice(i + 1).forEach(u => { const c = mid(u.cs); assert(!yIn(o.cs, c[0], c[1]) && !u.cs.some(p => yIn(o.cs, p[0], p[1])), `${l.id}: ${o.n || 'house'} and ${u.n || 'house'}`); });
      n++;
    });
  });
  assert(n > 6000, n + ' buildings');
});

test('one storey is the rule; two only in the biggest yards of the rich, never three', () => {
  const houses = lots.flatMap(l => items(l, 'h').map(o => [l, o])), two = houses.filter(([, o]) => o.fl > 1);
  assert(houses.every(([, o]) => o.fl === 1 || o.fl === 2));
  assert(two.every(([l]) => l.cls === 1), 'two storeys outside the first class: ' + two.filter(([l]) => l.cls > 1).map(([l]) => l.id));
  assert(two.length >= 8 && two.length < houses.length * 0.02, `${two.length} of ${houses.length}`);
});

test('yard sizes follow the decree of 1652: 40 × 20, 30 × 15 and 15 × 10 sazhens in the German Quarter', () => {
  const own = lots.filter(l => !l.rus && l.F.i > 0.3), side = (c, f) => median(own.filter(l => l.cls === c).map(l => f(l.F.W, l.F.E))) / 2.1336;
  [[1, 20, 5, 40, 9], [2, 15, 3.5, 30, 6], [3, 10, 3, 15, 5]].forEach(([c, w, dw, d, dd]) => {
    const short = side(c, Math.min), long = side(c, Math.max);
    assert(Math.abs(short - w) < dw && Math.abs(long - d) < dd, `class ${c}: ${long.toFixed(1)} × ${short.toFixed(1)} instead of ${d} × ${w}`);
  });
});

test('every yard opens on a street or a lane, and every lane leads somewhere', () => {
  lots.forEach(l => assert(l.F.i > 0.1, l.id));
  const shut = lots.filter(l => !l.gate && l.kind !== 'own');
  assert(shut.length < lots.length * 0.06, 'without a gate: ' + shut.length);
  all.list.forEach(q => {
    const touch = (P, Q) => P.some(p => Q.some((a, i) => ySeg(p[0], p[1], a, Q[(i + 1) % Q.length]) < 0.4)), open = q.lanes.map(P => P.some(p => p[2].i > 0.1 && p[2].k !== 'lane'));
    for (let more = true; more;) { more = false; q.lanes.forEach((P, i) => { if (!open[i] && q.lanes.some((Q, j) => open[j] && (touch(P, Q) || touch(Q, P)))) open[i] = more = true; }); }
    const lost = open.filter(o => !o).length;
    assert(lost <= Math.max(1, q.lanes.length * 0.34), `${q.id}: ${lost} of ${q.lanes.length} lanes lead nowhere`);
  });
});

test('nothing on the sites of the 3D models, on marked streets, in streams or in the river', () => {
  lots.forEach(l => items(l, 'h', 's', 'o').forEach(o => {
    const c = mid(o.cs), top = l.q.env.top(c[0], c[1]);
    l.q.keep.forEach(k => k.rects.forEach(r => assert(!r.in(c[0], c[1]), `${l.id} on ${k.M.id}`)));
    assert(!l.q.env.near(l.q.env.roads, c[0], c[1], 0.5), l.id + ' on a street');
    assert(!l.q.env.near(l.q.env.streams, c[0], c[1], 0.5), l.id + ' in a stream');
    assert(top && top.f.k !== 'w', `${l.id} ${o.n || 'house'} in the water`);
  }));
  /* the trodden ground of the models (courtArea) — their yard and the ways to the doors — stays free too */
  all.env.keep.forEach(k => k.ways.forEach(w => lots.forEach(l => items(l, 'h', 's', 'o', 'b').forEach(o => assert(yOverlap(o.cs, w) < 0.05, `${l.id} ${o.n || 'house'} on the way to ${k.M.id}`)))));
});

test('variety: many kinds of yards, neighbours differ', () => {
  const kinds = new Set(lots.map(l => l.kind));
  Object.keys(YARDS).filter(k => k !== 'timber').forEach(k => assert(kinds.has(k), 'no yard: ' + k));
  let same = 0, pairs = 0;
  all.list.filter(q => !q.store && !/солдатск/i.test(q.a.f.note || '')).forEach(q => q.lots.slice(1).forEach((l, i) => { if (l.kind === 'envoy' || l.kind === 'hut') return; pairs++; if (l.kind === q.lots[i].kind) same++; }));
  assert(same < pairs * 0.02, `${same} of ${pairs} pairs alike`);
  const in3 = k => lots.filter(l => l.kind === k).length;
  assert(in3('smith') > 60 && in3('groom') > 20 && in3('miller') >= 2 && in3('miller') <= 12, `${in3('smith')} ${in3('groom')} ${in3('miller')}`);
});

test('envoys live in Poslannikov lane, shops line Nemetskaya street, river yards have landing stages over the water', () => {
  const envoys = lots.filter(l => l.kind === 'envoy');
  assert(envoys.length >= 5 && envoys.filter(l => l.F.g.n === 'Посланников переулок').length >= envoys.length - 1, 'envoys ' + envoys.length);
  assert(lots.filter(l => l.shop && l.F.g.n === 'Немецкая улица').length >= 12, 'shops ' + lots.filter(l => l.shop).length);
  const piers = lots.flatMap(l => items(l, 'd').map(o => [l.q, o.ring])).concat(all.list.flatMap(q => q.piers.map(P => [q, P])));
  assert(piers.length >= 25, 'piers ' + piers.length);
  piers.forEach(([q, P]) => { const e = [(P[1][0] + P[2][0]) / 2, (P[1][1] + P[2][1]) / 2], a = q.env.top(e[0], e[1]); assert(a && a.f.k === 'w', q.id + ': a landing stage ends on dry land'); });
});

test('after an edit only the quarters around it are divided again', () => {
  const id = 'umxp8inziia5l', next = yardsOf(lib.edited({del: [id]}, 'all'), models('all'), warp, all), kept = next.list.filter(q => all.list.includes(q)).length;
  assert(!next.list.some(q => q.id === id));
  assert(kept > all.list.length - 12 && kept < all.list.length - 1, kept + ' kept of ' + all.list.length);
});

console.log(failed ? failed + ' failed' : 'all passed');
process.exitCode = failed ? 1 : 0;
