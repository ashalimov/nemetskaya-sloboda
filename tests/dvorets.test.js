// The Lefort Palace from the inside: both floors of about 1699. The file comes only when you walk in, nothing in it is simplified, and every room can be walked to.
// Usage: node tests/dvorets.test.js (from the site root). MODELS and the storeys code are taken from index.html as they are.
const fs = require('fs'), path = require('path'), assert = require('assert'), {gunzipSync} = require('zlib');
const ROOT = path.join(__dirname, '..'), html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let failures = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); } };
const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + 1); assert(i >= 0 && j > i, a); return html.slice(i, j); };
const MODELS = new Function(section('const MODELS =', 'const maybeOff =') + 'return MODELS;')(), HOME = MODELS.find(m => m.id === 'lefort'), H = HOME.hall, Q = H.rooms;
const {storeyMask, storeyY, storeySpot} = new Function(section('/* STOREYS-BEGIN', '/* STOREYS-END') + 'return {storeyMask, storeyY, storeySpot};')();
const glbLoosen = new Function(section('/* TIGHT-BEGIN', '/* TIGHT-END') + 'return glbLoosen;')();
const glb = url => { const b = gunzipSync(fs.readFileSync(path.join(ROOT, url.split('?')[0]))), n = b.readUInt32LE(12), g = {J: JSON.parse(b.toString('utf8', 20, 20 + n)), bin: new Uint8Array(b.subarray(28 + n))}; glbLoosen(g.J, g.bin); return g; };
const main = glb(HOME.url), rooms = glb(Q.url), D = rooms.J.extras.pokoi, NONE = new Float32Array(0);
const faces = (J, m) => J.meshes[m].primitives.reduce((n, p) => n + J.accessors[p.indices].count / 3, 0), named = n => rooms.J.nodes.find(q => q.name === n);
const fnv = d => { let h = 2166136261; for (const x of d) h = Math.imul(h ^ x, 16777619); return d.length + ':' + (h >>> 0); }, view = (g, i) => { const v = g.J.bufferViews[i]; return g.bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); };
const mask = F => ({...F, mask: storeyMask(NONE, F)});
const PORCH = {floors: H.floors.map(mask), stairs: H.stairs};      // before the rooms are there: only the steps outside
const ALL = {floors: PORCH.floors.concat(Q.floors.map((F, i) => mask({...F, stop: D.stop[i], pad: D.pad, ways: D.open.map(r => r[2] < -10 ? [r[0], r[1], -11, r[3]] : r)}))), stairs: H.stairs.concat(Q.stairs)};
const [LOW, UP] = ALL.floors.slice(-2), cell = (F, X, Z) => { const M = F.mask, i = Math.floor((X - M.x0) / 0.1), j = Math.floor((Z - M.z0) / 0.1); return i >= 0 && j >= 0 && i < M.nx && j < M.nz && !!M.way[j * M.nx + i]; };
// straight from one point to the next, step by step, as the page does; → the height of the floor at the end or null
const walk = (S, pts) => { let [X, Z, y] = pts[0]; for (const [a, b] of pts.slice(1)) while (Math.hypot(a - X, b - Z) > 0.06) { const l = Math.hypot(a - X, b - Z), h = storeyY(S, X + (a - X) / l * 0.05, Z + (b - Z) / l * 0.05, y); if (h === null) return null; X += (a - X) / l * 0.05; Z += (b - Z) / l * 0.05; y = h; } return +y.toFixed(2); };
const roomAt = (f, X, Z) => D.rooms.find(q => q.f === f && X >= q.r[0] && X <= q.r[1] && Z >= q.r[2] && Z <= q.r[3]);

test('the rooms are no model of the list: nothing asks for them until you come in', () => {
  assert(!MODELS.some(m => m.url === Q.url) && Q.with === HOME.id && fs.existsSync(path.join(ROOT, Q.url)));
  assert.strictEqual(html.split(Q.url).length, 2, 'the address of the file stands in one place');
  assert.strictEqual(fs.statSync(path.join(ROOT, Q.url)).size, Q.size, 'hall.rooms.size is for the per cent');
  assert(/const roomsNear = m => \{\n\s*if \(m\.rooms \|\| m\.wait \|\| LIVE \|\| BIRD/.test(html));
});

test('the palace from the outside is the same, its door and blind walls in a node of their own', () => {
  assert.deepStrictEqual(main.J.scenes[0].nodes.map(i => main.J.nodes[i].name), ['Palace', HOME.shut]);
  assert.strictEqual(main.J.meshes.reduce((n, m, i) => n + faces(main.J, i), 0), 88601);
  const names = main.J.meshes[1].primitives.map(p => main.J.materials[p.material].name);
  ['Oiled oak', 'Oak frames', 'Wrought iron', 'Hand-moulded brick'].forEach(n => assert(names.includes(n), n));
});

test('nothing of the model of the rooms is left out', () => {
  const J = rooms.J, kids = n => named(n).children.map(i => J.nodes[i]).filter(q => q.name !== 'Ground');
  assert.strictEqual(kids('Upper').length + kids('Lower').length, 601);
  assert.strictEqual([...kids('Upper'), ...kids('Lower')].reduce((n, q) => n + faces(J, q.mesh), 0), 495658);
  const own = main.J.images.filter(i => i.bufferView !== undefined).map(i => fnv(view(main, i.bufferView)));
  J.images.forEach(i => {
    if (i.extras && i.extras.same) return assert(own.includes(i.extras.same), i.name + ' is not in the file of the palace');
    const b = view(rooms, i.bufferView);
    if (i.mimeType === 'image/webp') assert.strictEqual(Buffer.from(b.subarray(8, 16)).toString('latin1'), 'WEBPVP8L', i.name + ' must be lossless');
    else assert(i.mimeType === 'image/jpeg' && b[0] === 0xFF && b[1] === 0xD8, i.name);
  });
});

test('from the yard up the steps to the door, and no further until the rooms are there', () => {
  for (const s of [1, -1]) {
    assert.strictEqual(walk(PORCH, [[s * 16.1, 11.6, 0.05], [s * 15, 11.6], [s * 7, 11.6], [0, 11.6]]), 3.65);
    assert(H.box.some(r => s * 16 > r[0] && s * 16 < r[1]));
  }
  assert.strictEqual(walk(PORCH, [[0, 11.6, 3.65], [0, 8]]), null);
  assert.strictEqual(walk(ALL, [[0, 11.6, 3.65], [0, 8]]), 3.65);
});

test('every room of both floors can be walked to, and each has its words', () => {
  const seen = new Set();
  [LOW, UP].forEach((F, f) => {
    const M = F.mask;
    for (let k = 0; k < M.way.length; k += 3) {
      if (!M.way[k]) continue;
      const X = M.x0 + (k % M.nx + 0.5) * 0.1, Z = M.z0 + (Math.floor(k / M.nx) + 0.5) * 0.1, r = roomAt(f, X, Z);
      if (!r) { assert(!f && Math.abs(X) < 7 && (Z < -10.5 || Z > 13), 'no words at ' + [f, X.toFixed(1), Z.toFixed(1)]); continue; }      // the very ends of the passages
      seen.add(r.n + r.r[0]);
    }
  });
  assert.strictEqual(seen.size, D.rooms.length);
  D.rooms.forEach(r => assert(r.t.length > 40 && r.t.length < 300 && /^[a-z]/.test(r.en), r.n));
  assert(/около 1699 года/.test(Q.by) && Q.year === 1699);
});

test('both stairs join the floors, the passages lead through to the river', () => {
  for (const s of [1, -1]) {
    assert.strictEqual(walk(ALL, [[s * 5, 12, 0.06], [s * 5, -4.5], [s * 12.2, -4.5], [s * 12.2, -6.1], [s * 14.5, -6.1], [s * 14.5, 0.3]]), 3.65);
    assert.strictEqual(walk(ALL, [[s * 14.5, 0.3, 3.65], [s * 14.5, -6.1]]), 0.06);
    assert(cell(LOW, s * 29.4, 6.9) && cell(LOW, s * 32.4, 6.9), 'both doors of the ice store');
    assert.strictEqual(walk(ALL, [[0, 0, 3.65], [s * 21, 0], [s * 25.4, 0.4], [s * 25.4, 3]]), 3.65);
    assert(!cell(UP, s * 14.5, -3) && !cell(LOW, s * 14.5, -3), 'no floor in the well of the stairs');
  }
  [-5, 0, 5].forEach(c => assert.strictEqual(walk(ALL, [[c, 13.4, 0.06], [c, -10.7]]), 0.06));
  assert(!cell(LOW, 2.5, 5) && !cell(UP, 0, 12.35) && !cell(UP, 20, 1.79), 'walls hold');
  const [X, Z, y] = storeySpot({floors: [LOW, UP]}, 24, -4, 0.06);
  assert(Math.hypot(X - 24, Z + 4) < 2.5 && y === 0.06);
});

test('the card tells what was inside, with the engravings, and keeps the whole note', () => {
  const i = html.indexOf("{id: 'lefort', n: 1,"), card = html.slice(i, html.indexOf("{id: 'mons', n: 2,", i));
  ['Что было внутри', '476 аршин', 'Большая столовая палата', 'Восемь покоев', 'Подклет', 'Что в убранстве придумано', "hall: 'Войти во дворец'", 'ubranstvo-1699.md'].forEach(t => assert(card.includes(t), t));
  [...card.matchAll(/(?:src|full): '((?:img|docs)\/[^']+)'/g)].forEach(m => assert(fs.existsSync(path.join(ROOT, m[1])), m[1]));
  const note = fs.readFileSync(path.join(ROOT, 'docs/lefort/ubranstvo-1699.md'), 'utf8');
  ['476 аршин', '«4 палаты живых»', '31 морской пейзаж', 'Феофилакта Шанского', 'Источники и пределы точности', 'Как мы расположили помещения'].forEach(t => assert(note.includes(t), t));
  [...note.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].forEach(m => assert(fs.existsSync(path.join(ROOT, 'docs/lefort', m[1])), m[1]));
});

console.log(failures ? failures + ' failed' : 'all passed');
process.exit(failures ? 1 : 0);
