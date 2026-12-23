// Run with node tests/kirochny.test.js from the site root. Use the same warped map as the app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {gunzipSync} = require('node:zlib');
const html = fs.readFileSync('index.html', 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + 1);
  assert(i >= 0 && j > i, start);
  return html.slice(i, j);
}
const {MODELS, PLACES, modelFrame, modelLL, modelAtLL} = new Function(
  section('const SRC =', 'const PLAN_PAGE') + section('/* MATH-BEGIN', '/* MATH-END') +
  'const warp = buildWarp(BASE_PAIRS), inEra = () => true;\n' +
  section('const MODELS =', 'const maybeOff =') + section('function modelFrame(', 'const modelLines =') +
  'return {MODELS, PLACES, modelFrame, modelLL, modelAtLL};'
)();

const get = id => MODELS.find(m => m.id === id);
const house = get('anna-mons'), yard = get('mons-dvor'), bidloo = get('bidloo-town');
const F = modelFrame(house);
// +Z of the surviving chambers runs east along the street.
function east(m, x = 0, z = 0) {
  const [lat, lon] = modelLL(modelFrame(m), x, z);
  return -F.uz * (lon - F.c[1]) * F.kx - F.ux * (lat - F.c[0]) * F.kz;
}
function ground(m, node, axis) {
  const buf = gunzipSync(fs.readFileSync(m.url.split('?')[0]));
  const glb = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  const mesh = glb.meshes[glb.nodes.find(n => n.name === node).mesh];
  const pos = mesh.primitives.map(p => glb.accessors[p.attributes.POSITION]);
  return [Math.min(...pos.map(a => a.min[axis])), Math.max(...pos.map(a => a.max[axis]))];
}
const [a, b] = ground(yard, 'yard_ground', 2);
const [c, d] = ground(bidloo, 'court_ground', 0);
assert.equal(b - a, 62);
assert.equal(d - c, 68);
assert.deepEqual(bidloo.foot[0], [c, d, 0, 84]);
assert.deepEqual(yard.at, house.at);
assert.deepEqual(yard.to, house.to);
for (const depth of [0, 84]) {
  assert(Math.abs(east(bidloo, c, depth) - b) < 0.05, 'shared boundary');
}
const kostel = get('kostel'), church = get('petr-pavel');
assert(east(kostel, 18.2) < a && east(church, 19.49) > east(bidloo, d), 'churches outside the yards');
const centres = [east(kostel), east(house), east(bidloo, -2.4, 19.5), east(church)];
const steps = centres.slice(1).map((x, i) => x - centres[i]);
assert(steps.every(dx => dx > 0) && Math.max(...steps) - Math.min(...steps) < 5, 'even spacing');
for (const m of [kostel, house, bidloo, church]) {
  const [lat, lng] = PLACES.find(p => p.id === m.place).ll;
  assert.equal(modelAtLL({lat, lng})?.id, m.id, 'map pin for ' + m.id);
}
console.log('ok    Starokirochny yards, spacing and map pins');
