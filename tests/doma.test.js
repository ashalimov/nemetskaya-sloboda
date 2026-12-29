// Places 23–27: Lefort's first house and his animal park, Gregori's pharmacy, the bridge over the Kukuy, Gordon's yard — and what every card promises.
// Usage: node tests/doma.test.js (from the site root). MODELS, PLACES and the map maths are taken from index.html as they are.
const fs = require('fs'), path = require('path'), assert = require('assert'), {gunzipSync} = require('zlib');
const ROOT = path.join(__dirname, '..'), html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), Y = JSON.parse(fs.readFileSync(path.join(ROOT, 'usadby.json'), 'utf8')), LAYER = JSON.parse(fs.readFileSync(path.join(ROOT, 'layer1739.json'), 'utf8'));
let failures = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); } };
const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + 1); assert(i >= 0 && j > i, a); return html.slice(i, j); };
const {SRC, MODELS, PLACES, ALBUM, modelFrame, modelLL, warp} = new Function(section('const SRC =', 'const PLAN_PAGE') + section('const ALBUM =', '\n];') + '\n];' + section('/* MATH-BEGIN', '/* MATH-END') + 'const warp = buildWarp(BASE_PAIRS), inEra = () => true;\n' +
  section('const MODELS =', 'const maybeOff =') + section('function modelFrame(', 'const modelLines =') + 'return {SRC, MODELS, PLACES, ALBUM, modelFrame, modelLL, warp};')();
const get = id => MODELS.find(m => m.id === id), place = id => PLACES.find(p => p.id === id), NEW = {'lefort-1693': 23, zverinec: 24, 'apteka-gregori': 25, 'most-kukuy': 26, gordon: 27}, YARDS = ['lefort-1693', 'zverinec-1694', 'gordon-1694', 'apteka-gregori'];
const metres = (a, b) => Math.hypot((a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180), (a[0] - b[0]) * 110574), inR = (r, x, z, e = 0) => x >= r[0] - e && x <= r[1] + e && z >= r[2] - e && z <= r[3] + e;
const glb = m => { const b = gunzipSync(fs.readFileSync(path.join(ROOT, m.url.split('?')[0]))); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))); };

test('every place has a number of its own, 1 to 27, and a mark on the map; the lane of the pharmacy and the pharmacy are two places', () => {
  assert.deepStrictEqual(PLACES.map(p => p.n).sort((a, b) => a - b), PLACES.map((p, i) => i + 1));
  assert.strictEqual(PLACES.length, 27);
  Object.entries(NEW).forEach(([id, n]) => { assert.strictEqual(place(id).n, n); assert(place(id).peter && place(id).after && place(id).plan && place(id).more && place(id).more.docs, id); });
  assert(metres(place('apteka').ll, place('apteka-gregori').ll) > 150);
});

test('what a card promises is there: sources, pictures with their sizes, documents, the model of its 3D view', () => {
  PLACES.forEach(p => {
    const text = JSON.stringify(p);
    p.src.concat(p.more && p.more.src || []).forEach(k => assert(SRC[k], p.id + ': source ' + k));
    for (const [, u] of text.matchAll(/\\"((?:docs|img)\/[^"\\#?]+)|"((?:docs|img)\/[^"#?]+)/g).map(m => [0, m[1] || m[2]])) assert(fs.existsSync(path.join(ROOT, decodeURIComponent(u))), p.id + ': ' + u);
    for (const m of text.matchAll(/blob\/main\/((?:docs)\/[^"\\#?]+)/g)) assert(fs.existsSync(path.join(ROOT, decodeURIComponent(m[1]))), p.id + ': ' + m[1]);
    if (p.v3 && p.v3.model) assert(get(p.v3.model), p.id + ': ' + p.v3.model);
  });
  Object.keys(NEW).forEach(id => [place(id).pic].concat((place(id).more.sec || []).map(s => s[2])).filter(Boolean).forEach(q => {
    const b = fs.readFileSync(path.join(ROOT, q.src)); let i = 2;
    while (b[i] === 0xFF && !(b[i + 1] >= 0xC0 && b[i + 1] <= 0xC2)) i += 2 + b.readUInt16BE(i + 2);
    assert.deepStrictEqual([b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)], [q.w, q.h], q.src);
  }));
});

test('what had gone by 1739 stands only in the time of Peter: Lefort, his animals, Gordon; the pharmacy and the bridge stand in both', () => {
  assert.deepStrictEqual(PLACES.filter(p => p.early).map(p => p.id).sort(), ['gordon', 'lefort-1693', 'zverinec']);
  ['lefort-1693', 'zverinec-1694', 'gordon-1694'].forEach(id => assert(get(id).early && !get(id).later && get(id).was, id));
  ['apteka-gregori', 'most-kukuy'].forEach(id => assert(!get(id).early && !get(id).later, id));
  const [zoo, bed] = [get('zverinec-1694'), get('sad-yug-1724')];
  assert(zoo.look.of === bed.look.of && zoo.look.era !== bed.look.era && place('zverinec').show[1] === zoo.look.era && place('zverinec').look.btns.map(b => b[0]).join() === zoo.look.era + ',' + bed.look.era, 'the park and the flower bed take turns');
});

test('the plan of the yards: known kinds, every outline has an area and lies in its yard or on the way to it; the trees too', () => {
  assert.deepStrictEqual(Object.keys(Y.m).filter(id => id !== 'dva-yabloka').sort(), [...YARDS].sort());      // the fifth yard has a test of its own: usadba.test.js
  const looks = section('const PARK_2D =', 'const ParkLayer');
  Y.kinds.forEach(k => assert(new RegExp('\\b' + k + ': \\[').test(looks), 'no colour for ' + k));
  YARDS.forEach(id => {
    const M = get(id), room = M.foot.concat(M.clear || [], M.courtArea || []);
    Y.m[id].flat.forEach(([k, d, ...rs]) => rs.forEach((r, n) => {
      let x = 0, z = 0, a = 0; const P = [];
      for (let i = 0; i < r.length; i += 2) { x += r[i] / 10; z += r[i + 1] / 10; P.push([x, z]); assert(room.some(q => inR(q, x, z, 0.8)), id + ' ' + Y.kinds[k] + ' ' + [x, z]); }
      P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; });
      assert(r.length >= 6 && Math.abs(a) / 2 > 0.05 && Y.kinds[k] && [0, 1].includes(d), id + ' ' + Y.kinds[k] + ' ' + n);
    }));
    const b = Buffer.from(Y.m[id].trees, 'base64');
    for (let i = 0; i + 6 < b.length; i += 7) assert(M.foot.some(q => inR(q, b.readInt16LE(i) / 10, b.readInt16LE(i + 2) / 10)), id + ': a tree over the fence');
  });
});

test('rooms: one can walk from the door to every corner and back out; the nodes of the hall and of what may be taken away are in the file', () => {
  ['lefort-1693', 'gordon-1694', 'apteka-gregori'].forEach(id => {
    const M = get(id), H = M.hall, J = glb(M), names = J.nodes.map(n => n.name), box = Array.isArray(H.box[0]) ? H.box : [H.box];
    H.nodes.concat(M.maybe ? M.maybe.node : []).forEach(n => assert(names.includes(n), id + ': no node ' + n));
    [H.walk, H.free].filter(Boolean).forEach(W => {
      const all = W.concat(M.way), seen = new Set([0]), touch = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > -0.001 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > -0.001;
      for (let more = true; more;) { more = false; all.forEach((r, i) => { if (!seen.has(i) && [...seen].some(k => touch(all[k], r))) { seen.add(i); more = true; } }); }
      assert.strictEqual(seen.size, all.length, id + ': cut off ' + JSON.stringify(all.filter((r, i) => !seen.has(i))));
      assert(W.some(r => inR(r, ...H.at)), id + ': comes in off the way');
      W.forEach(r => [[r[0], r[2]], [r[1], r[3]]].forEach(([x, z]) => assert(box.some(b => inR(b, x, z, 0.05)), id + ': outside the room ' + [x, z])));
    });
    assert(M.way.every(w => !box.some(b => w[0] > b[0] && w[1] < b[1] && w[2] > b[2] && w[3] < b[3])), id + ': a door inside the room');
    assert(!box.some(b => inR(b, ...H.out)), id + ': does not come out');
    M.floor.forEach(f => assert(f.length === 5 && f[0] < f[1] && f[2] < f[3] && f[4] > 0, id + ' floor'));
  });
});

test('the bridge stands on the ends of the bridge of the markup and has its length', () => {
  const o = get('most-kukuy').over, b = LAYER.br.find(q => q[0] === o.br), p = b[2].map(v => v / LAYER.q), [a, c] = [warp.toMap(p[0], p[1]), warp.toMap(p[2], p[3])];
  assert(b[1] === 'log' && Math.abs(metres(a, c) - 2 * o.L) < 0.5, metres(a, c));
  assert(place('most-kukuy').parts.includes(o.br) && html.includes(o.br + ": ['") && metres(place('most-kukuy').ll, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]) < 3);
});

test('where they stand: the pharmacy by the Upper market, the animals across the river, Gordon between the lane and the river — as in the owner’s placement notes', () => {
  const at = (id, X, Z) => modelLL(modelFrame(get(id)), X, Z), size = id => { const f = get(id).foot[0]; return [f[1] - f[0], f[3] - f[2]].map(Math.round); };
  const market = LAYER.f.find(f => f[0] === 'umy041az7jcqt')[2], pts = []; for (let i = 0; i < market.length; i += 2) pts.push(warp.toMap(market[i] / LAYER.q, market[i + 1] / LAYER.q));
  const door = at('apteka-gregori', -12.5, 41.5), m = p => [(p[1] - door[1]) * 111320 * Math.cos(door[0] * Math.PI / 180), (p[0] - door[0]) * 110574], P = pts.map(m);
  const far = Math.min(...P.map((p, i) => { const q = P[(i + 1) % P.length], dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, -(p[0] * dx + p[1] * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] + dx * t, p[1] + dy * t); }));
  assert(far > 8 && far < 45, 'from the door of the pharmacy to the market ' + far.toFixed(0) + ' m');
  assert(metres(at('apteka-gregori', -12.5, 41.5), [55.768238735853785, 37.674326717251574]) < 1.5, 'the door');
  assert(metres(at('lefort-1693', 0, 0), [55.76355659, 37.6836108]) < 1 && metres(at('zverinec-1694', 0, 0), [55.7632595, 37.68692256]) < 1, 'Lefort');
  assert.deepStrictEqual([size('gordon-1694'), size('apteka-gregori'), size('lefort-1693')], [[194, 102], [43, 85], [140, 116]]);      /* 90 × 47 and 40 × 20 sazhens */
  Object.keys(NEW).forEach(id => { const M = MODELS.find(m => m.place === id); assert(M && metres(place(id).ll, at(M.id, 0, 0)) < 60, id + ': the mark is off the yard'); });
});

test('the album sends to the new places: the pharmacy and the evening at Lefort’s', () => {
  assert.deepStrictEqual(ALBUM.filter(a => a.place in NEW).map(a => [a.t, a.place]), [['Аптека Грегори', 'apteka-gregori'], ['Вечер у Франца Лефорта', 'lefort-1693']]);
});

console.log(failures ? failures + ' failed' : '\nall passed');
process.exit(failures ? 1 : 0);
