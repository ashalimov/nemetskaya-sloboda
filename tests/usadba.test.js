// The house on the meadow: a joke of the authors of the map. No number, no card, no outline — and every room of it can be walked to.
// Usage: node tests/usadba.test.js (from the site root). MODELS and the storeys code are taken from index.html as they are.
const fs = require('fs'), path = require('path'), assert = require('assert'), {gunzipSync} = require('zlib');
const ROOT = path.join(__dirname, '..'), html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), LAYER = JSON.parse(fs.readFileSync(path.join(ROOT, 'layer1739.json'), 'utf8'));
let failures = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); } };
const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + 1); assert(i >= 0 && j > i, a); return html.slice(i, j); };
const MODELS = new Function(section('const MODELS =', 'const maybeOff =') + 'return MODELS;')(), get = id => MODELS.find(m => m.id === id), HOME = get('dva-yabloka'), ROOMS = get('dva-yabloka-dom');
const {storeyMask, storeyY, storeySpot, STOREY} = new Function(section('/* STOREYS-BEGIN', '/* STOREYS-END') + 'return {storeyMask, storeyY, storeySpot, STOREY};')();
const glbLoosen = new Function(section('/* TIGHT-BEGIN', '/* TIGHT-END') + 'return glbLoosen;')();
const glb = m => { const b = gunzipSync(fs.readFileSync(path.join(ROOT, m.url.split('?')[0]))), n = b.readUInt32LE(12), g = {J: JSON.parse(b.toString('utf8', 20, 20 + n)), bin: new Uint8Array(b.subarray(28 + n))}; glbLoosen(g.J, g.bin); return g; };
const triangles = (g, skip) => {                                  // all triangles of the file, nine numbers each, without the nodes to skip
  const {J, bin} = g, out = [], read = (i, A, k) => { const a = J.accessors[i], v = J.bufferViews[a.bufferView], o = (v.byteOffset || 0) + (a.byteOffset || 0); return new A(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + a.count * k * A.BYTES_PER_ELEMENT)); };
  J.scenes[0].nodes.map(i => J.nodes[i]).filter(n => n.name !== skip).forEach(n => J.meshes[n.mesh].primitives.forEach(p => {
    const P = read(p.attributes.POSITION, Float32Array, 3), I = read(p.indices, J.accessors[p.indices].componentType === 5125 ? Uint32Array : Uint16Array, 1);
    for (const i of I) out.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  }));
  return out;
};
const H = ROOMS.hall, home = glb(HOME), rooms = glb(ROOMS), T = Float32Array.from(triangles(home, HOME.shut).concat(triangles(rooms)));
const S = {floors: H.floors.map(F => ({...F, mask: storeyMask(T, F)})), stairs: H.stairs};
// walk in a straight line from one point to the next, step by step, as the page does; → the height of the floor at the end or null
const walk = pts => { let [X, Z] = pts[0], y = pts[0][2]; for (const [a, b] of pts.slice(1)) { for (let k = 0; Math.hypot(a - X, b - Z) > 0.06; k++) { const l = Math.hypot(a - X, b - Z), h = storeyY(S, X + (a - X) / l * 0.05, Z + (b - Z) / l * 0.05, y); if (h === null || k > 1000) return null; X += (a - X) / l * 0.05; Z += (b - Z) / l * 0.05; y = h; } } return y; };

test('the lonely house of the markup is gone for good, and the estate stands in its place without a word about it', () => {
  const id = 'umxhfsf9ryhge';
  assert(!LAYER.f.some(f => f[0] === id) && !LAYER.houses[id] && LAYER.gone.includes(id));
  [HOME, ROOMS].forEach(M => { assert(M.quiet && !M.place && !M.foot && !M.tap && !M.later && !M.early && !M.look && !M.novel && !M.maybe, M.id); assert(fs.existsSync(path.join(ROOT, M.url)), M.url); });
  assert(!html.slice(0, html.indexOf('const MODELS =')).includes('dva-yabloka') && ROOMS.with === HOME.id && ROOMS.indoor && ROOMS.near < 600);
  assert.deepStrictEqual([ROOMS.at, ROOMS.to], [HOME.at, HOME.to]);
});

test('the plan of the yard lies inside its fence, in known colours', () => {
  const Y = JSON.parse(fs.readFileSync(path.join(ROOT, 'usadby.json'), 'utf8')), my = Y.m[HOME.id], looks = section('const PARK_2D =', 'const ParkLayer'), room = [[-40.6, 20.8, -30.8, 10.6], [-20.8, 20.8, -54.8, -30.4]], inside = (x, z) => room.some(r => x > r[0] && x < r[1] && z > r[2] && z < r[3]);
  Y.kinds.forEach(k => assert(new RegExp('\\b' + k + ': \\[').test(looks), 'no colour for ' + k));
  my.flat.forEach(([k, d, ...rs]) => rs.forEach(r => { for (let i = 0, x = 0, z = 0; i < r.length; i += 2) { x += r[i] / 10; z += r[i + 1] / 10; assert(inside(x, z), Y.kinds[k] + ' ' + [x, z]); } }));
  assert(my.flat.some(f => Y.kinds[f[0]] === 'roofs') && Buffer.from(my.trees, 'base64').length === 26 * 7);
});

test('the tight packing is undone: every number back in its place', () => {
  // four vertices and two triangles written by hand, as tools/glb_web.py --tight does
  const xyz = [[1.5, -2, 0.25], [1.5, 0, 0.25], [-3, 0, 100], [-3, -2, 99.875]], I = [0, 1, 2, 0, 2, 3], g = 8192, bin = new Uint8Array(64), J = {bufferViews: [{byteOffset: 0, byteLength: 48, extensions: {SLOBODA_tight: {k: 'float', n: 3, g}}}, {byteOffset: 48, byteLength: 12, extensions: {SLOBODA_tight: {k: 'index', s: 2}}}]};
  [0, 1, 2].forEach(k => xyz.forEach((v, i) => { const d = v[k] * g - (i ? xyz[i - 1][k] * g : 0), z = d < 0 ? -d * 2 - 1 : d * 2; [0, 1, 2, 3].forEach(b => { bin[k * 16 + b * 4 + i] = Math.floor(z / 256 ** b) % 256; }); }));
  I.reduce((top, x, i) => { bin[48 + i] = top - x; return Math.max(top, x + 1); }, 0);
  glbLoosen(J, bin);
  assert.deepStrictEqual([...new Float32Array(bin.buffer, 0, 12)], xyz.flat()); assert.deepStrictEqual([...new Uint16Array(bin.buffer, 48, 6)], I);
  const cells = [[250, 1], [3, 0], [3, 255]], b = new Uint8Array(6); [0, 1].forEach(k => cells.forEach((c, i) => { b[k * 3 + i] = c[k] - (i ? cells[i - 1][k] : 0) & 255; }));
  glbLoosen({bufferViews: [{byteLength: 6, extensions: {SLOBODA_tight: {k: 'byte', n: 2}}}]}, b); assert.deepStrictEqual([...b], cells.flat());
  // and the files themselves: vertices inside the box the file names, no index past the end
  [home, rooms].forEach(({J, bin}) => J.meshes.forEach(m => m.primitives.forEach(p => {
    const a = J.accessors[p.attributes.POSITION], P = new Float32Array(bin.buffer, J.bufferViews[a.bufferView].byteOffset, a.count * 3), i = J.accessors[p.indices], Q = new (i.componentType === 5125 ? Uint32Array : Uint16Array)(bin.buffer, J.bufferViews[i.bufferView].byteOffset, i.count);
    for (let k = 0; k < P.length; k++) if (!(P[k] >= a.min[k % 3] - 1e-4 && P[k] <= a.max[k % 3] + 1e-4)) assert.fail(m.name + ': vertex ' + (k / 3 | 0) + ' is off');
    for (let k = 0; k < Q.length; k++) if (Q[k] >= a.count) assert.fail(m.name + ': index ' + k);
  })));
});

test('the files hold what the page asks for: the closed doors apart, the rooms apart', () => {
  const names = g => g.J.scenes[0].nodes.map(i => g.J.nodes[i].name);
  assert(names(home).includes(HOME.shut) && !names(home).includes('Hall'), names(home).join());
  H.nodes.forEach(n => assert(names(rooms).includes(n), n));
  assert(names(rooms).includes('Through'));
});

test('the light of the rooms: a cell for every corner of the house, bright at the windows, lamps in the cellar, and folds for every vertex', () => {
  const {J, bin} = rooms, g = J.nodes.find(n => n.name === 'Hall').extras.glow, v = J.bufferViews[g.view], [nx, ny, nz] = g.dim, b = H.box[0], V = new Uint8Array(bin.buffer, v.byteOffset, v.byteLength);
  assert.strictEqual(V.length, nx * ny * nz * 4); assert(g.org[0] <= -7.7 && g.org[0] + nx * g.step >= 7.7 && g.org[2] <= b[2] + 0.2 && g.org[2] + nz * g.step >= b[3] - 0.2 && g.org[1] <= -3.13 && g.org[1] + ny * g.step >= 9);
  const at = (x, y, z) => V[((Math.floor((z - g.org[2]) / g.step) * ny + Math.floor((y - g.org[1]) / g.step)) * nx + Math.floor((x - g.org[0]) / g.step)) * 4];
  const light = {study: at(4.6, 6.2, 5), window: at(7.2, 6.4, 4.4), living: at(0, 6.4, 3), dining: at(5, 2.4, 4), cellar: at(5, -1.2, 3), under: at(4.6, 5.2, 4.2)};
  if (process.argv[2]) console.log('      ', JSON.stringify(light));
  Object.entries(light).forEach(([k, a]) => assert(a > 60, k + ': ' + a)); assert(light.window > light.study, 'the window is brighter');
  const mats = J.materials.map(m => m.name); J.meshes.forEach(m => m.primitives.forEach(p => {
    const s = p.attributes._SHADE; if (s === undefined) { assert(/^(Crystal|Greenhouse glass)$/.test(mats[p.material]), m.name + ' ' + mats[p.material]); return; }
    const a = J.accessors[s]; assert.strictEqual(a.count, J.accessors[p.attributes.POSITION].count); assert(new Uint8Array(bin.buffer, J.bufferViews[a.bufferView].byteOffset, a.count).every(x => x < 32));
  }));
  assert(H.glow && H.glow.k > 0 && ROOMS.hall === H && !home.J.nodes.some(n => n.extras && n.extras.glow));
});

test('every storey has room to walk: at least a fifth of its floor', () => {
  S.floors.forEach((F, i) => {
    const area = F.mask.way.reduce((a, v) => a + v, 0) * STOREY.C ** 2, all = (F.box[1] - F.box[0]) * (F.box[3] - F.box[2]);
    if (process.argv[2]) { fs.writeFileSync(path.join(process.argv[2], 'mask' + i + '.pgm'), Buffer.concat([Buffer.from(`P5 ${F.mask.nx} ${F.mask.nz} 255\n`), Buffer.from(F.mask.way.map(v => v ? 255 : 40))])); console.log('      ', i, F.y, area.toFixed(1), 'of', all.toFixed(0), 'm²'); }
    assert(area > all * 0.2, 'floor ' + i + ': ' + area.toFixed(1) + ' of ' + all.toFixed(0));
  });
});

test('from the front door one gets everywhere: both storeys, the balcony, the kitchen, the cellar, the garden door; and to the rooms of the other houses', () => {
  const stairs = [[0, 6.5, 0.72], [0, 2.5], [-0.5, 0.56], [-4.1, 0.5], [-4.1, -0.55], [-0.6, -0.56], [-0.2, 2]];
  const way = {hall: [[0, 6.5, 0.72], [0, 5], [0, 2]], garden: [[0, 6.5, 0.72], [0, 3], [0.6, -3], [0, -5.4], [0, -8]], up: stairs, balcony: stairs.concat([[0, 5], [0, 7.3], [1.75, 7.3], [1.75, 8.1]]), kitchen: [[0, 6.5, 0.72], [0.6, 0], [0.8, -4.95], [2.6, -4.95], [3.7, -5.3]],
    cellar: [[3.7, -5.3, 0.72], [4.7, -5.35], [4.7, -0.8], [5.6, -0.6]]};
  const ends = {hall: 0.72, garden: 0.72, up: 4.95, balcony: 4.95, kitchen: 0.72, cellar: -3.13};
  Object.entries(way).forEach(([n, w]) => { const y = walk(w); assert(y !== null && Math.abs(y - ends[n]) < 0.01, n + ': ' + y); });
  H.doors.forEach(d => { assert(storeyY(S, d.at[0], d.at[1], d.y) !== null, 'inside the door ' + d.at); assert(!H.box.some(b => d.out[0] > b[0] && d.out[0] < b[1] && d.out[1] > b[2] && d.out[1] < b[3]), 'outside the door ' + d.out); });
});

test('nobody walks through walls, over the open cellar or on the air of a stairwell', () => {
  assert.strictEqual(walk([[0, 2.5, 0.72], [5, 2.5]]), null, 'through the wall of the dining room');
  assert.strictEqual(storeyY(S, 4.7, -4.2, 0.72), null, 'over the hatch');
  assert.strictEqual(storeyY(S, -2.5, 0, 4.95), null, 'over the stairs');
  assert.strictEqual(storeyY(S, 0, 7.6, 0.72), H.floors[0].y, 'the porch is on the way'); assert.strictEqual(storeyY(S, 0, 9.5, 4.95), null, 'off the balcony');
  const q = storeySpot(S, 5, 2.5, 0.72); assert(q && q[2] === 0.72 && storeyY(S, q[0], q[1], q[2]) !== null);
});

if (failures) { console.log('\nfailed: ' + failures); process.exit(1); }
console.log('\nall passed');
