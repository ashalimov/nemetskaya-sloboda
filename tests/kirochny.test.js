/* Four yards of Starokirochny lane: node tests/kirochny.test.js (from the site root). The map maths and MODELS are taken from index.html as they are.
   X runs along the lane to the east, Z into the quarter, both in metres from the middle of the surviving van der Hulst chambers. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');
const root = path.join(__dirname, '..'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + 1);
  assert(i >= 0 && j > i, start);
  return html.slice(i, j);
}
const {MODELS, PLACES, modelFrame, modelLL, modelAtLL, warp} = new Function(
  section('const SRC =', 'const PLAN_PAGE') + section('/* MATH-BEGIN', '/* MATH-END') +
  'const warp = buildWarp(BASE_PAIRS), inEra = () => true;\n' +
  section('const MODELS =', 'const maybeOff =') + section('function modelFrame(', 'const modelLines =') +
  'return {MODELS, PLACES, modelFrame, modelLL, modelAtLL, warp};'
)();

const get = id => MODELS.find(m => m.id === id), near = (a, b, d, text) => assert(Math.abs(a - b) <= d, `${text}: ${a} instead of ${b}`);
const house = get('anna-mons'), inn = get('mons-dvor'), bidloo = get('bidloo-town'), kostel = get('kostel'), kirha = get('petr-pavel'), mission = get('kostel-yard'), parish = get('kirha-yard');
const F = modelFrame(house);
/* a point of a model in the common axes: +X of the chambers looks at the lane (−Z here), +Z runs along it */
function common(m, x, z) {
  const [lat, lon] = modelLL(modelFrame(m), x, z), e = (lon - F.c[1]) * F.kx, s = -(lat - F.c[0]) * F.kz;
  return [-F.uz * e + F.ux * s, -(F.ux * e + F.uz * s)];
}
const toMap = (X, Z) => modelLL(F, -Z, X);
const rects = (m, list) => list.map(([a, b, c, d]) => [[a, c], [b, c], [b, d], [a, d]].map(p => common(m, ...p)));
function glb(url) {
  const buf = gunzipSync(fs.readFileSync(path.join(root, url.split('?')[0]))), n = buf.readUInt32LE(12);
  return {J: JSON.parse(buf.toString('utf8', 20, 20 + n)), bin: buf.subarray(28 + n)};
}
function ground(m, node, axis) {
  const {J} = glb(m.url), at = J.meshes[J.nodes.find(n => n.name === node).mesh].primitives.map(p => J.accessors[p.attributes.POSITION]);
  return [Math.min(...at.map(a => a.min[axis])), Math.max(...at.map(a => a.max[axis]))];
}

/* 1. two doctors' yards as wide as in the census of 1745, six metres of the lane between them */
const [a, b] = ground(inn, 'yard_ground', 2), [c, d] = ground(bidloo, 'court_ground', 0);
near(b - a, 62, 0.01, 'the yard of the chambers');
near(d - c, 68, 0.01, "Bidloo's yard");
for (const z of [0, 84]) near(common(bidloo, c, z)[0] - b, 6, 0.05, 'the lane between the fences');
assert.deepEqual(bidloo.foot[0], [c, d, 0, 84]);
const lane = bidloo.courtArea[1], free = bidloo.clear[1];
assert.equal(lane[1] - lane[0], 4);
assert.equal(free[1] - free[0], 6);
assert(/lane/.test(lane[4]), 'the lane has words of its own');

/* 2. the churches stand outside the doctors' yards, their own yards lie next to them and share their axes */
for (const [yard, church] of [[inn, house], [mission, kostel], [parish, kirha]]) {
  assert.deepEqual([yard.at, yard.to, yard.with, yard.block], [church.at, church.to, church.id, 'kirochny'], yard.id);
  assert(MODELS.indexOf(yard) > MODELS.indexOf(church), yard.id + ' after its building');
}
const xs = m => m.walls.flatMap(r => rects(m, [r])[0]).map(p => p[0]), edge = m => [Math.min(...xs(m)), Math.max(...xs(m))];
const line = [edge(mission), [a, b], [common(bidloo, c, 0)[0], common(bidloo, d, 0)[0]], edge(parish)];
line.slice(1).forEach((q, i) => assert(q[0] > line[i][1] + 0.3, `yards ${i} and ${i + 1} do not overlap: ${line[i][1].toFixed(2)} and ${q[0].toFixed(2)}`));
[[kostel, 0, 0, -63, 8], [house, 0, 0, 0, 0], [bidloo, -2.4, 19.5, 73.1, 3.5], [kirha, 0, 0, 134, 8]].forEach(([m, x, z, X, Z]) => {
  const p = common(m, x, z);
  near(p[0], X, 0.05, m.id + ' along the lane');
  near(p[1], Z, 0.05, m.id + ' into the quarter');
});

/* 3. everything fits into the quarter of the plan of 1739 */
const L = JSON.parse(fs.readFileSync(path.join(root, 'layer1739.json'), 'utf8')), ring = L.f.find(f => f[0] === 'umxp8z8rgsu20')[2], quarter = [];
for (let k = 0; k < ring.length; k += 2) quarter.push([ring[k] / L.q, ring[k + 1] / L.q]);
const inside = ([x, y]) => quarter.reduce((s, p, i) => { const q = quarter[(i + 1) % quarter.length]; return (p[1] > y) !== (q[1] > y) && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0] ? !s : s; }, false);
for (const m of [inn, bidloo, mission, parish]) rects(m, m.walls).flat().forEach(p => assert(inside(warp.toPlan(...toMap(...p))), `${m.id}: ${p.map(v => v.toFixed(1))} is outside the quarter`));

/* 3a. the mission's yard has a corner on Nemetskaya street, 18 sazhens along it; the garden behind is narrower, beside it live the neighbours */
const poly = quarter.map(p => warp.toMap(...p)).map(([lat, lon]) => { const e = (lon - F.c[1]) * F.kx, s = -(lat - F.c[0]) * F.kz; return [-F.uz * e + F.ux * s, -(F.ux * e + F.uz * s)]; });
const [nw, sw] = [poly[5], poly[0]], street = z => nw[0] + (sw[0] - nw[0]) * (z - nw[1]) / (sw[1] - nw[1]);   /* the west edge of the quarter */
const west = rects(mission, mission.walls).filter(q => Math.min(...q.map(p => p[0])) < -119).flat(), wx = Math.min(...west.map(p => p[0])), wz = west.filter(p => p[0] < -119).map(p => p[1]);
for (const z of [-17, 21.5]) assert(wx - street(z) > 0 && wx - street(z) < 3, `the fence stands by the street: ${(wx - street(z)).toFixed(2)} m from its edge at ${z}`);
near(Math.max(...wz) - Math.min(...wz), 18 * 2.1336, 0.6, 'the yard along Nemetskaya street');
const [n] = mission.notch, corner = common(mission, n[1], n[2]);
near(corner[0], -98, 0.3, "the neighbours' land beside the garden");
near(corner[1], 21.5, 0.3, "the neighbours' land behind the front yard");
for (const list of [mission.clear || [], mission.fenced, kostel.clear]) list.forEach(r => assert(r[0] > n[1] - 1 || r[3] <= n[2] + 0.1, "the neighbours' land is left to their houses: " + r));
const [lo] = glb(mission.url).J.nodes.filter(q => q.name === 'Yard').map(q => glb(mission.url).J.meshes[q.mesh].primitives.map(p => glb(mission.url).J.accessors[p.attributes.POSITION].min[0]).sort((a, b) => a - b)[0]);
near(lo, -56.73, 0.1, 'the fence in the file');

/* 4. one can walk: the ways through the gates, along the lane, to the garden, the graves, the school and the parsonage */
const walls = [inn, bidloo, mission, parish].flatMap(m => m.walls.map(r => [m.id, rects(m, [r])[0]])).concat([['kostel', kostel.line.map(p => common(kostel, ...p))], ['petr-pavel', kirha.line.map(p => common(kirha, ...p))]]);
const segDist = (p, q, r) => { const vx = r[0] - q[0], vz = r[1] - q[1], t = Math.max(0, Math.min(1, ((p[0] - q[0]) * vx + (p[1] - q[1]) * vz) / (vx * vx + vz * vz || 1))); return Math.hypot(q[0] + vx * t - p[0], q[1] + vz * t - p[1]); };
const inPoly = (p, w) => w.reduce((s, u, i) => { const v = w[(i + 1) % w.length]; return (u[1] > p[1]) !== (v[1] > p[1]) && p[0] < (v[0] - u[0]) * (p[1] - u[1]) / (v[1] - u[1]) + u[0] ? !s : s; }, false);
const WAYS = {
  'the mission gate and the church': [[-70.56, -39], [-70.56, -6], [-87.8, -6], [-87.8, 5.7]],
  'the garden and the graves': [[-87.8, 5.7], [-87.8, 20.5], [-65, 20.5], [-65, 53.5], [-43, 53.5]],
  'the arbour between the beds': [[-65, 39], [-92.2, 39.1]],
  'the doors of the mission houses': [[-70, -5], [-112, -5], [-113.8, -5.2]],
  'the front yard to the street': [[-87.8, 5.7], [-105, 5], [-105, 18], [-118, 18]],
  'the gate of the Lutheran church': [[115, -31], [115, -5], [112, -5], [112, 8]],
  'from the square': [[171, 10], [156, 10]],
  'the school and the parsonage': [[112, 8], [112, 21], [121, 21], [121, 26], [134, 26], [121, 26], [121, 44]],
  'the lane': [[38.5, -30], [38.5, 80]]
};
for (const [name, way] of Object.entries(WAYS)) way.slice(1).forEach((q, i) => {
  const p = way[i], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.25);
  for (let k = 0; k <= n; k++) {
    const at = [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n];
    for (const [id, w] of walls) assert(!inPoly(at, w) && w.every((u, j) => segDist(at, u, w[(j + 1) % w.length]) > 0.4), `${name}: ${id} stands in the way at ${at.map(v => v.toFixed(1))}`);
  }
});

/* 5. the files: pictures that are left out are in the files loaded before, the roof of the gate is a node of its own */
const has = m => { const own = glb(m.url).J.images || [], from = [m.with, m.tex].filter(Boolean).flatMap(id => has(get(id))); return from.concat(own.map(im => im.extras && im.extras.same ? '' : fnv(m, im))); };
function fnv(m, im) {
  const {J, bin} = glb(m.url), v = J.bufferViews[im.bufferView], q = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
  let h = 2166136261;
  for (let i = 0; i < q.length; i++) h = Math.imul(h ^ q[i], 16777619);
  return q.length + ':' + (h >>> 0);
}
for (const m of [inn, bidloo, mission, parish]) {
  const base = [m.with, m.tex].filter(Boolean).flatMap(id => has(get(id)));
  (glb(m.url).J.images || []).forEach(im => assert(!(im.extras && im.extras.same) || base.includes(im.extras.same), `${m.id}: no picture ${im.name}`));
}
const nodes = glb(mission.url).J.nodes.map(n => n.name);
assert(nodes.includes(mission.maybe.node) && nodes.includes(mission.beds.node), 'nodes of the mission yard: ' + nodes);

/* 6. pins of the map stand on their buildings */
for (const m of [kostel, house, bidloo, kirha]) {
  const [lat, lng] = PLACES.find(p => p.id === m.place).ll;
  assert.equal((modelAtLL({lat, lng}) || {}).id, m.id, 'map pin for ' + m.id);
}
console.log('ok    Starokirochny lane: yards, the lane, ways, files and map pins');
