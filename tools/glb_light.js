/* Lighter copy of a 3D model (.glb, glTF 2.0) for the site, before tools/glb_web.py: the same look with a fraction of the triangles.
   The hospital models are put together from thousands of boxes: every log, sash bar and picket has six sides, and most of those sides touch
   something else or look into rooms nobody enters on the site.

   Usage: node tools/glb_light.js source.glb out.glb recipe.json
   The recipe (docs/gospital/legche-1707.json, docs/starokirochny/legche-kostel-dvor.json):
     drop    nodes to leave out, at any depth; "Name*" is a prefix (furnished rooms behind closed doors, trees the site plants itself)
     yard    "Name*" — these nodes are gathered into one, "Yard", all the others into "House"
     own     nodes that stay on their own, under their own names: what a visitor may take off (MODELS: maybe — the roof of the mission's gate)
             What is seen of such a node only from the hall goes to one more, "<name> inside": the tables of Lefort's hall go away together with it
     turn    {"node": [X, Z], …} — these nodes make half a turn round the vertical through the point (a house whose door looked at the fence)
     move    [{node, part, from, to, along, wide, copy, gone}, …], after turn, one by one — what stands of the node within part, [X0, X1, Z0, Z1]
             (cut along its borders; without part, all of it), is carried so that the point from, [X, Z], gets to the point to. along: where its
             +X will look, [1, 0] by default; wide: so many times longer that way. copy: it stays in its old place as well; gone: it is taken
             away for good. So the mission's yard got its corner on Nemetskaya street: the new fences are spans of the author's own
     inside  [[X0, X1, Z0, Z1], …] — footprints of the buildings: nobody stands there, so faces turned into them are not needed
     eye     height of a visitor's eyes above the ground, m (default 1.6)
     hall    {y, rooms: [[X0, X1, Z0, Z1], …]} — a room one may enter: y is the height of the eyes there. Faces seen only from it go to a node
             of their own, "Hall", which the site draws only for those who are inside (MODELS: hall.nodes). In a house of several storeys a room
             has its own height of the eyes, the fifth number; a staircase is a few small rooms one above another
     leaves  {shut: ["Name*"], open: ["Name*"]} — the leaves of the front doors in two positions: closed ones, for those who see the house from
             afar and have not loaded its rooms, and open ones. What is seen from outside only through the open doors goes to one more node,
             "Through", together with the open leaves: the site keeps it in the file of the rooms. through: [[x0, y0, z0, x1, y1, z1], …] — the
             doorways themselves: rays at random hardly ever find a way out through one, so some are aimed at them
     veil    ["Name*"] — nodes that only hide and do not go to the file: the earth round a cellar
     clear   [material, …] — glass one sees through (a greenhouse, the crystals of a chandelier): it keeps its transparency and hides nothing
     grid    coordinates are rounded to 1/grid of a metre (default 1024: a millimetre); carved frames and candlesticks need 8192
     glass   material of the window panes. From outside they become dark one-sided panes (material "pane"), from inside there is no glass
             at all: the yard is seen through the window, and the rooms behind other windows need not exist
     doors   [[[x, y, z], [x, y, z], [x, y, z], [x, y, z]], …] — open doorways closed from outside with a dark sheet (counter-clockwise as seen
             by the one outside): inside it is dark, from the hall one looks out
     apart   {node, name} — what has no picture in this node (the plants of the herb beds) becomes a node of its own: the site hides it for those
             who come close and plants its own herbs there (MODELS: beds). within: [[X0, X1, Z0, Z1], …] — only what stands in these beds
     split   {"node": m} — faces of that node longer than m metres are cut into pieces: a sheet of sand has to follow the slope of the yard
     rays    how many directions are tried for every face (default 64 on each side, and as many again towards those in the hall)
     gap     big faces nobody seems to see get so many directions more for every square metre (default 4000, at most 12000 a face): the boards behind
             a log wall show only in the seams between the logs, a centimetre wide, but without them the sky shines through the house

   A face stays when at least one ray from it reaches an eye: above the ground outside the footprints, in the hall, or far away in the sky.
   Colours go into the vertices: materials that differ only in colour become one, so 40 draw calls turn into 15; colours the vertices already
   have are kept. Leaves cut out by transparency (alphaMode MASK) all stay and hide nothing: one sees through them.
   Nodes with transforms of their own are not supported: these models have none. */
'use strict';
const fs = require('fs');
const [src, dst, rec] = process.argv.slice(2);
if (!rec) { console.error('Usage: node tools/glb_light.js source.glb out.glb recipe.json'); process.exit(1); }
const R = JSON.parse(fs.readFileSync(rec, 'utf8')), t0 = Date.now();

/* ---------- read ---------- */
const buf = fs.readFileSync(src);
if (buf.readUInt32LE(0) !== 0x46546C67) throw new Error(src + ': not a .glb');
const jl = buf.readUInt32LE(12), J = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8')), bin = buf.subarray(20 + jl + 8);
const TYPES = {5121: [Uint8Array, 1], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4]}, SIZE = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4};
const read = i => {
  const a = J.accessors[i], v = J.bufferViews[a.bufferView], [A, el] = TYPES[a.componentType], n = a.count * SIZE[a.type], o = (v.byteOffset || 0) + (a.byteOffset || 0);
  if (v.byteStride && v.byteStride !== el * SIZE[a.type]) throw new Error('interleaved data are not supported');
  return new A(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + n * el));
};
const colours = i => {                                           /* colours of the vertices, 0…1, three numbers each */
  if (i === undefined) return null;
  const a = J.accessors[i], c = read(i), w = SIZE[a.type], k = a.normalized ? 1 / (a.componentType === 5121 ? 255 : 65535) : 1;
  return Float32Array.from({length: a.count * 3}, (_, q) => c[Math.floor(q / 3) * w + q % 3] * k);
};
const like = (name, d) => !!d && (d.endsWith('*') ? name.startsWith(d.slice(0, -1)) : name === d), gone = name => (R.drop || []).some(d => like(name, d));
const any = (L, name) => (L || []).some(d => like(name, d)), clear = i => (R.clear || []).includes(J.materials[i].name || '');
const parts = [];                                                /* {node, mat, P, U, I} — primitives that stay */
(function walk(list) {
  list.forEach(i => {
    const n = J.nodes[i];
    if (gone(n.name || '')) return;
    if (n.matrix || n.translation || n.rotation || n.scale) throw new Error('node ' + n.name + ' has a transform: not supported');
    if (n.mesh !== undefined) J.meshes[n.mesh].primitives.forEach(p => parts.push({node: n.name, mat: p.material, P: read(p.attributes.POSITION),
      U: p.attributes.TEXCOORD_0 === undefined ? null : read(p.attributes.TEXCOORD_0), C: colours(p.attributes.COLOR_0), I: read(p.indices),
      always: J.materials[p.material].alphaMode === 'MASK' || any(R.leaves && R.leaves.shut, n.name)}));
    walk(n.children || []);
  });
})(J.scenes[J.scene || 0].nodes);
parts.forEach(p => {                                             /* half a turn: the winding of the faces stays */
  const c = (R.turn || {})[p.node];
  if (c) for (let i = 0; i < p.P.length; i += 3) { p.P[i] = 2 * c[0] - p.P[i]; p.P[i + 2] = 2 * c[1] - p.P[i + 2]; }
});
/* a part of the model carried to another place: a fence is cut between two posts, a house or a tree goes whole */
const cutOut = (p, r) => {                                       /* → [what is inside the rectangle, the rest]; faces across its border are cut */
  const W = 3 + (p.U ? 2 : 0) + (p.C ? 3 : 0), at = i => [...p.P.subarray(i * 3, i * 3 + 3), ...(p.U ? p.U.subarray(i * 2, i * 2 + 2) : []), ...(p.C ? p.C.subarray(i * 3, i * 3 + 3) : [])];
  const two = [0, 1].map(() => ({V: [], I: [], ids: new Map()}));
  const put = (q, v) => q.V.push(...v) / W - 1, old = (q, i) => { if (!q.ids.has(i)) q.ids.set(i, put(q, at(i))); return q.ids.get(i); };
  const fan = (q, f) => { const n = f.map(v => put(q, v)); for (let i = 2; i < n.length; i++) q.I.push(n[0], n[i - 1], n[i]); };
  const sides = [[0, 1, r[0]], [0, -1, r[1]], [2, 1, r[2]], [2, -1, r[3]]], d = (v, [ax, s, t]) => s * (v[ax] - t);
  for (let i = 0; i < p.I.length; i += 3) {
    const t = [p.I[i], p.I[i + 1], p.I[i + 2]], v = t.map(at);
    if (v.every(q => sides.every(e => d(q, e) >= 0))) { two[0].I.push(...t.map(q => old(two[0], q))); continue; }
    if (sides.some(e => v.every(q => d(q, e) <= 0))) { two[1].I.push(...t.map(q => old(two[1], q))); continue; }
    let f = v;
    for (const e of sides) {
      const a = [], b = [];
      f.forEach((q, k) => {
        const n = f[(k + 1) % f.length], u = d(q, e), w = d(n, e);
        (u >= 0 ? a : b).push(q);
        if (u * w < 0) { const m = q.map((x, c) => x + (n[c] - x) * u / (u - w)); a.push(m); b.push(m); }
      });
      if (b.length > 2) fan(two[1], b);
      f = a;
      if (f.length < 3) break;
    }
    if (f.length > 2) fan(two[0], f);
  }
  return two.map(({V, I}) => {
    const n = V.length / W, pick = (o, w) => Float32Array.from({length: n * w}, (_, k) => V[Math.floor(k / w) * W + o + k % w]);
    return {...p, P: pick(0, 3), U: p.U && pick(3, 2), C: p.C && pick(p.U ? 5 : 3, 3), I};
  });
};
(R.move || []).forEach(m => {
  const [ux, uz] = m.along || [1, 0], w = m.wide || 1, mine = parts.filter(p => p.node === m.node);
  let n = 0;
  mine.forEach(p => {
    const [a, b] = m.part ? cutOut(p, m.part) : [{...p, P: p.P.slice()}, null], stay = m.copy ? [p] : b && b.I.length ? [b] : [];
    n += a.I.length / 3;
    if (!m.gone) for (let i = 0; i < a.P.length; i += 3) {
      const x = (a.P[i] - m.from[0]) * w, z = a.P[i + 2] - m.from[1];
      a.P[i] = m.to[0] + x * ux - z * uz;
      a.P[i + 2] = m.to[1] + x * uz + z * ux;
    }
    parts.splice(parts.indexOf(p), 1, ...stay, ...(m.gone || !a.I.length ? [] : [a]));
  });
  if (!n) throw new Error('move: nothing of ' + m.node + ' is there: ' + JSON.stringify(m.part));
});
parts.forEach(p => {                                             /* long faces in pieces: the longest side in half, and again */
  const m = (R.split || {})[p.node];
  if (!m) return;
  if (p.C) throw new Error('split: node ' + p.node + ' has colours in its vertices: not supported');
  const P = [...p.P], U = p.U && [...p.U], I = [];
  const mid = (a, b) => { for (let d = 0; d < 3; d++) P.push((P[a * 3 + d] + P[b * 3 + d]) / 2); if (U) U.push((U[a * 2] + U[b * 2]) / 2, (U[a * 2 + 1] + U[b * 2 + 1]) / 2); return P.length / 3 - 1; };
  const len = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  const cut = (a, b, c) => {
    const l = [len(a, b), len(b, c), len(c, a)], k = l.indexOf(Math.max(...l));
    if (l[k] <= m) { I.push(a, b, c); return; }
    if (k === 0) { const q = mid(a, b); cut(a, q, c); cut(q, b, c); } else if (k === 1) { const q = mid(b, c); cut(a, b, q); cut(a, q, c); } else { const q = mid(c, a); cut(a, b, q); cut(q, b, c); }
  };
  for (let i = 0; i < p.I.length; i += 3) cut(p.I[i], p.I[i + 1], p.I[i + 2]);
  p.P = new Float32Array(P);
  p.U = U && new Float32Array(U);
  p.I = I;
});
const matName = i => J.materials[i].name || '', GLASS = p => R.glass && matName(p.mat) === R.glass;

/* doorways: dark sheets, seen from outside only */
const DARK = {name: 'doorway', pbrMetallicRoughness: {baseColorFactor: [0.02, 0.015, 0.011, 1], metallicFactor: 0, roughnessFactor: 1}};
if ((R.doors || []).length) {
  J.materials.push(DARK);
  R.doors.forEach(q => parts.push({node: 'Doorways', mat: J.materials.length - 1, P: new Float32Array(q.flat()), U: null, I: new Uint16Array([0, 1, 2, 0, 2, 3]), always: true}));
}

/* ---------- triangles and faces: a face is what shares vertices ---------- */
const nTri = parts.reduce((n, p) => n + p.I.length / 3, 0), T = new Float64Array(nTri * 9), faceOf = new Int32Array(nTri), thin = new Uint8Array(nTri), faces = [];
let k = 0;
parts.forEach((p, pi) => {
  const up = Int32Array.from({length: p.P.length / 3}, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < p.I.length; i += 3) { up[root(p.I[i + 1])] = root(p.I[i]); up[root(p.I[i + 2])] = root(p.I[i]); }
  const ids = new Map();
  for (let i = 0; i < p.I.length; i += 3, k++) {
    for (let c = 0; c < 3; c++) for (let d = 0; d < 3; d++) T[k * 9 + c * 3 + d] = p.P[p.I[i + c] * 3 + d];
    const r = root(p.I[i]);
    if (!ids.has(r)) { ids.set(r, faces.length); faces.push({part: pi, tris: [], out: false, hall: false}); }
    faceOf[k] = ids.get(r);
    thin[k] = J.materials[p.mat].alphaMode === 'MASK' || clear(p.mat) ? 1 : any(R.leaves && R.leaves.shut, p.node) ? 2 : any(R.leaves && R.leaves.open, p.node) ? 3 : 0;
    faces[faceOf[k]].tris.push(k);
  }
});

/* ---------- a tree of boxes over all triangles ---------- */
const order = Uint32Array.from({length: nTri}, (_, i) => i), cen = new Float64Array(nTri * 3), lo = new Float64Array(nTri * 3), hi = new Float64Array(nTri * 3);
for (let i = 0; i < nTri; i++) for (let d = 0; d < 3; d++) {
  const a = T[i * 9 + d], b = T[i * 9 + 3 + d], c = T[i * 9 + 6 + d];
  lo[i * 3 + d] = Math.min(a, b, c) - 1e-6; hi[i * 3 + d] = Math.max(a, b, c) + 1e-6; cen[i * 3 + d] = (lo[i * 3 + d] + hi[i * 3 + d]) / 2;
}
const box = new Float64Array(nTri * 2 * 6 + 12), kid = new Int32Array(nTri * 2 + 2), from = new Int32Array(nTri * 2 + 2), num = new Int32Array(nTri * 2 + 2);
let nBox = 0;
const build = (a, b) => {
  const id = nBox++, B = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], C = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = a; i < b; i++) for (let d = 0; d < 3; d++) {
    const t = order[i] * 3 + d;
    B[d] = Math.min(B[d], lo[t]); B[d + 3] = Math.max(B[d + 3], hi[t]); C[d] = Math.min(C[d], cen[t]); C[d + 3] = Math.max(C[d + 3], cen[t]);
  }
  box.set(B, id * 6);
  const ax = [0, 1, 2].sort((p, q) => (C[q + 3] - C[q]) - (C[p + 3] - C[p]))[0];
  if (b - a <= 4 || C[ax + 3] - C[ax] < 1e-9) { from[id] = a; num[id] = b - a; return id; }
  const s = order.subarray(a, b).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]), m = a + (s.length >> 1);
  build(a, m);
  kid[id] = build(m, b);                                         /* the first child is id + 1 */
  return id;
};
build(0, nTri);
/* does anything stand in the way before tMax? */
const stack = new Int32Array(128);
const blocked = (ox, oy, oz, dx, dy, dz, tMax, pass = 2) => {       /* pass — the leaves that are not there: 2, the closed ones, or 3, the open ones */
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let n = 0;
  stack[n++] = 0;
  while (n) {
    const id = stack[--n], b = id * 6;
    const x0 = (box[b] - ox) * ix, x1 = (box[b + 3] - ox) * ix, y0 = (box[b + 1] - oy) * iy, y1 = (box[b + 4] - oy) * iy, z0 = (box[b + 2] - oz) * iz, z1 = (box[b + 5] - oz) * iz;
    const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0), far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), tMax);
    if (!(near <= far)) continue;
    if (!num[id]) { stack[n++] = kid[id]; stack[n++] = id + 1; continue; }
    for (let i = from[id]; i < from[id] + num[id]; i++) {
      const th = thin[order[i]];
      if (th === 1 || th === pass) continue;                     /* foliage and clear glass: the light goes through */
      const t = order[i] * 9, ax = T[t], ay = T[t + 1], az = T[t + 2], e1x = T[t + 3] - ax, e1y = T[t + 4] - ay, e1z = T[t + 5] - az, e2x = T[t + 6] - ax, e2y = T[t + 7] - ay, e2z = T[t + 8] - az;
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const f = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az, u = f * (sx * px + sy * py + sz * pz);
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (dx * qx + dy * qy + dz * qz);
      if (v < 0 || u + v > 1) continue;
      const q = f * (e2x * qx + e2y * qy + e2z * qz);
      if (q > 1e-7 && q < tMax) return true;
    }
  }
  return false;
};

/* ---------- who can see a face ---------- */
let seed = 1739;
const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, seed | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const EYE = R.eye || 1.6, IN = R.inside || [], RAYS = R.rays || 64, H = R.hall, within = (L, x, z) => L.some(r => x > r[0] && x < r[1] && z > r[2] && z < r[3]);
const levels = [...new Set(H ? H.rooms.map(r => r[4] ?? H.y) : [])].map(y => ({y, rooms: H.rooms.filter(r => (r[4] ?? H.y) === y)})), STOREYS = levels.length > 1, LEAVES = R.leaves;
const normalOf = t => {
  const a = t * 9, ux = T[a + 3] - T[a], uy = T[a + 4] - T[a + 1], uz = T[a + 5] - T[a + 2], vx = T[a + 6] - T[a], vy = T[a + 7] - T[a + 1], vz = T[a + 8] - T[a + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};
const GAP = R.gap ?? 4000, more = {faces: 0, found: 0};
faces.forEach(f => {
  f.leaf = !!LEAVES && any(LEAVES.open, parts[f.part].node);      /* an open leaf is not there while the doors are closed */
  if (any(R.veil, parts[f.part].node)) return;
  if (parts[f.part].always) { f[f.leaf ? 'ajar' : 'out'] = true; return; }
  const N = f.tris.map(normalOf), A = N.map(n => Math.hypot(...n)), sum = A.reduce((a, b) => a + b, 0);
  if (!(sum > 1e-10)) { f.none = true; return; }
  const look = i => {
    let w = rnd() * sum, j = 0;
    while (j < A.length - 1 && w > A[j]) w -= A[j++];
    if (!A[j]) return;
    const s = i % 2 ? -1 : 1, nx = N[j][0] / A[j] * s, ny = N[j][1] / A[j] * s, nz = N[j][2] / A[j] * s, t = f.tris[j] * 9;
    let a = rnd(), b = rnd();
    if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const c = 1 - a - b, ox = T[t] * c + T[t + 3] * a + T[t + 6] * b + nx * 0.001, oy = T[t + 1] * c + T[t + 4] * a + T[t + 7] * b + ny * 0.001, oz = T[t + 2] * c + T[t + 5] * a + T[t + 8] * b + nz * 0.001;
    const u = rnd() * 2 - 1, ph = rnd() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    let dx = q * Math.cos(ph), dy = u, dz = q * Math.sin(ph);
    if (dx * nx + dy * ny + dz * nz < 0) { dx = -dx; dy = -dy; dz = -dz; }
    if (H && !f.hall) for (const L of levels) {
      const e = (L.y - oy) / dy;
      if (e > 0 && e < 200 && within(L.rooms, ox + dx * e, oz + dz * e) && !blocked(ox, oy, oz, dx, dy, dz, e)) { f.hall = true; break; }
    }
    if (!f.out) {
      const e = (EYE - oy) / dy, meet = e > 0 && !within(IN, ox + dx * e, oz + dz * e);
      if (!LEAVES) { if (meet ? !blocked(ox, oy, oz, dx, dy, dz, e) : dy > 0 && !blocked(ox, oy, oz, dx, dy, dz, 1e5)) f.out = true; }
      else if (meet || dy > 0) {                                 /* first with the doors closed, then with the doors open */
        if (!f.leaf && !blocked(ox, oy, oz, dx, dy, dz, meet ? e : 1e5, 3)) f.out = true;
        else if (!f.ajar && !blocked(ox, oy, oz, dx, dy, dz, meet ? e : 1e5)) f.ajar = true;
      }
    }
  };
  for (let i = 0; i < RAYS * 2 && !(f.out && (f.hall || !H)); i++) look(i);
  if (!f.out && !f.hall && !f.ajar && sum / 2 > 0.06) {                     /* seen only through a gap? (what the hall shows stays in the hall) */
    const n = Math.min(12000, Math.round(sum / 2 * GAP));
    more.faces++;
    for (let i = 0; i < n && !f.out && !f.ajar; i++) look(i);
    if (f.out || f.ajar) more.found++;
  }
  if (LEAVES && LEAVES.through && !f.out && !f.ajar) for (let i = 0, n = RAYS * 2 + Math.min(6000, Math.round(sum * 100)); i < n; i++) {      /* from the face through a doorway to an eye in the street; a ceiling is seen by a corner of it */
    let w = rnd() * sum, j = 0;
    while (j < A.length - 1 && w > A[j]) w -= A[j++];
    const t = f.tris[j] * 9, q = LEAVES.through[i % LEAVES.through.length];
    let a = rnd(), b = rnd();
    if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const c = 1 - a - b, ox = T[t] * c + T[t + 3] * a + T[t + 6] * b, oy = T[t + 1] * c + T[t + 4] * a + T[t + 7] * b, oz = T[t + 2] * c + T[t + 5] * a + T[t + 8] * b;
    const dx = q[0] + (q[3] - q[0]) * rnd() - ox, dy = q[1] + (q[4] - q[1]) * rnd() - oy, dz = q[2] + (q[5] - q[2]) * rnd() - oz, l = Math.hypot(dx, dy, dz) || 1, e = (EYE - oy) / dy * l, k = 0.001 / l;
    if (!(e > l) || e > 150 || within(IN, ox + dx / l * e, oz + dz / l * e)) continue;
    if (!blocked(ox + dx * k, oy + dy * k, oz + dz * k, dx / l, dy / l, dz / l, e)) { f.ajar = true; break; }
  }
  /* the hall once more, from the other end: can the face see somebody standing there? Rays at random hardly ever find the way through a doorway */
  const close = STOREYS && !f.hall && (() => {                      /* several storeys: the rooms nearest to the face first */
    const t = f.tris[f.tris.length >> 1] * 9, m = [0, 1, 2].map(d => (T[t + d] + T[t + 3 + d] + T[t + 6 + d]) / 3), off = (v, a, b) => Math.max(a - v, 0, v - b);
    return H.rooms.map(r => [Math.hypot(off(m[0], r[0], r[1]), ((r[4] ?? H.y) - m[1]) * 1.5, off(m[2], r[2], r[3])), r]).sort((a, b) => a[0] - b[0]).map(q => q[1]);
  })();
  if (H && !f.hall) for (let i = 0; i < RAYS * 2; i++) {
    let w = rnd() * sum, j = 0;
    while (j < A.length - 1 && w > A[j]) w -= A[j++];
    const t = f.tris[j] * 9, r = close ? close[i % 8 < 4 ? 0 : i % 8 < 6 ? 1 : i % 8 < 7 ? 2 : (i >> 3) % close.length] || close[0] : H.rooms[i % 4 ? 0 : i / 4 % H.rooms.length];
    let a = rnd(), b = rnd();
    if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const c = 1 - a - b, ox = T[t] * c + T[t + 3] * a + T[t + 6] * b, oy = T[t + 1] * c + T[t + 4] * a + T[t + 7] * b, oz = T[t + 2] * c + T[t + 5] * a + T[t + 8] * b;
    const dx = r[0] + (r[1] - r[0]) * rnd() - ox, dy = (r[4] ?? H.y) - oy, dz = r[2] + (r[3] - r[2]) * rnd() - oz, l = Math.hypot(dx, dy, dz), k = 0.001 / l;
    if (!blocked(ox + dx * k, oy + dy * k, oz + dz * k, dx / l, dy / l, dz / l, l - 0.002)) { f.hall = true; break; }
  }
});

/* ---------- materials: colour to the vertices, one material for all that differ only in colour ---------- */
const keyOf = i => {
  const m = J.materials[i], b = m.pbrMetallicRoughness || {};
  return JSON.stringify([b.baseColorTexture ? b.baseColorTexture.index : -1, b.metallicFactor ?? 1, b.roughnessFactor ?? 1, m.emissiveFactor || 0, m.alphaMode || 0, !!m.doubleSided]);
};
const picName = i => { const b = J.materials[i].pbrMetallicRoughness || {}; return b.baseColorTexture ? J.images[J.textures[b.baseColorTexture.index].source].name : 'plain'; };
const out = new Map();                                           /* node|material → pieces */
const count = {out: 0, ajar: 0, hall: 0, none: 0}, was = nTri;
const used = new Map();                                          /* key → set of source materials */
const take = (node, mi, key, p, tris) => {
  const id = node + '|' + key;
  if (!out.has(id)) out.set(id, {node, key, list: []});
  out.get(id).list.push({p, mi, tris});
  if (!used.has(key)) used.set(key, new Set());
  used.get(key).add(mi);
};
/* a pane that looks into a room: the back of a double glass, seen from outside through another window. From inside it would be a dark sheet */
const inward = (p, t) => {
  const v = q => [0, 1, 2].map(k => p.P[p.I[t * 3 + q] * 3 + k]), [a, b, c] = [v(0), v(1), v(2)], e = b.map((x, k) => x - a[k]), f = c.map((x, k) => x - a[k]);
  const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) || 1, x = (a[0] + b[0] + c[0]) / 3 + n[0] / l * 0.3, z = (a[2] + b[2] + c[2]) / 3 + n[2] / l * 0.3;
  return (R.inside || []).some(r => x > r[0] && x < r[1] && z > r[2] && z < r[3]);
};
let base = 0;
parts.forEach((p, pi) => {
  const n = p.I.length / 3, A = [], B = [], C = [];
  if (any(R.veil, p.node)) { base += n; return; }
  for (let i = 0; i < n; i++) {
    const f = faces[faceOf[base + i]];
    if (f.out && !(GLASS(p) && inward(p, i))) A.push(i); else if (f.ajar && !GLASS(p)) C.push(i); else if (f.hall && !GLASS(p)) B.push(i);
  }
  base += n;
  const key = GLASS(p) ? 'glass' : matName(p.mat) === 'doorway' ? 'doorway' : keyOf(p.mat);
  const own = R.apart && p.node === R.apart.node && picName(p.mat) === 'plain', W = own && R.apart.within;
  const bed = t => W.some(r => [0, 1, 2].every(q => { const v = p.I[t * 3 + q] * 3; return p.P[v] > r[0] && p.P[v] < r[1] && p.P[v + 2] > r[2] && p.P[v + 2] < r[3]; }));
  const H = W ? A.filter(bed) : own ? A : [], rest = W ? A.filter(t => !bed(t)) : own ? [] : A;
  if (H.length) take(R.apart.name, p.mat, key, p, H);
  if (rest.length) take((R.own || []).includes(p.node) ? p.node : like(p.node, R.yard) ? 'Yard' : 'House', p.mat, key, p, rest);
  if (B.length) take((R.own || []).includes(p.node) ? p.node + ' inside' : 'Hall', p.mat, key, p, B);
  if (C.length) take('Through', p.mat, key, p, C);
  count.out += A.length; count.ajar += C.length; count.hall += B.length; count.none += n - A.length - B.length - C.length;
});

/* ---------- write ---------- */
const GRID = R.grid || 1024;
const chunks = [], views = [], accs = [];
let off = 0;
const view = (ta, extra) => {
  const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength), pad = (4 - b.length % 4) % 4;
  views.push(Object.assign({buffer: 0, byteOffset: off, byteLength: b.length}, extra));
  chunks.push(b, Buffer.alloc(pad));
  off += b.length + pad;
  return views.length - 1;
};
const mats = [], texs = [], imgs = [], matAt = new Map(), texAt = new Map(), names = new Set();
const texOf = i => {
  if (texAt.has(i)) return texAt.get(i);
  const im = J.images[J.textures[i].source], v = J.bufferViews[im.bufferView];
  imgs.push({name: im.name, mimeType: im.mimeType, bufferView: view(new Uint8Array(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)))});
  texs.push({source: imgs.length - 1});
  texAt.set(i, texs.length - 1);
  return texs.length - 1;
};
const matOf = key => {
  if (matAt.has(key)) return matAt.get(key);
  const list = [...used.get(key)], m = JSON.parse(JSON.stringify(J.materials[list[0]])), b = m.pbrMetallicRoughness;
  let name = list.length === 1 ? m.name : picName(list[0]);
  if (key === 'glass') { name = 'pane'; delete m.alphaMode; m.doubleSided = false; Object.assign(b, {baseColorFactor: [0.034, 0.063, 0.089, 1], metallicFactor: 0, roughnessFactor: 0.2}); delete b.baseColorTexture; }
  while (names.has(name)) name += ' 2';
  names.add(name);
  m.name = name;
  if (key !== 'glass' && key !== 'doorway') b.baseColorFactor = [1, 1, 1, clear(list[0]) ? (b.baseColorFactor || [1, 1, 1, 1])[3] : 1];
  if (b.baseColorTexture) b.baseColorTexture = {index: texOf(b.baseColorTexture.index)};
  mats.push(m);
  matAt.set(key, mats.length - 1);
  return mats.length - 1;
};
const meshes = new Map();
[...out.values()].forEach(g => {
  const plainColour = g.key === 'glass' || g.key === 'doorway', P = [], U = [], C = [], I = [], hasU = !!g.list[0].p.U && g.key !== 'glass';
  g.list.forEach(({p, mi, tris}) => {
    const at = new Map(), c = ((J.materials[mi].pbrMetallicRoughness || {}).baseColorFactor || [1, 1, 1, 1]).map(v => Math.round(Math.min(1, v) * 65535));
    tris.forEach(t => {
      for (let q = 0; q < 3; q++) {
        const v = p.I[t * 3 + q];
        if (!at.has(v)) {
          at.set(v, P.length / 3);
          for (let d = 0; d < 3; d++) P.push(Math.round(p.P[v * 3 + d] * GRID) / GRID);
          if (hasU) U.push(Math.round(p.U[v * 2] * GRID * 2) / GRID / 2, Math.round(p.U[v * 2 + 1] * GRID * 2) / GRID / 2);
          C.push(...(p.C ? [0, 1, 2].map(d => Math.round(Math.min(1, p.C[v * 3 + d]) * c[d])) : c.slice(0, 3)), 0);
        }
        I.push(at.get(v));
      }
    });
  });
  const n = P.length / 3, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { mn[i % 3] = Math.min(mn[i % 3], P[i]); mx[i % 3] = Math.max(mx[i % 3], P[i]); }
  const attributes = {POSITION: accs.push({bufferView: view(new Float32Array(P)), componentType: 5126, count: n, type: 'VEC3', min: mn, max: mx}) - 1};
  if (hasU) attributes.TEXCOORD_0 = accs.push({bufferView: view(new Float32Array(U)), componentType: 5126, count: n, type: 'VEC2'}) - 1;
  if (!plainColour) attributes.COLOR_0 = accs.push({bufferView: view(new Uint16Array(C), {byteStride: 8}), componentType: 5123, normalized: true, count: n, type: 'VEC3'}) - 1;
  const big = n > 65535, indices = accs.push({bufferView: view(big ? new Uint32Array(I) : new Uint16Array(I)), componentType: big ? 5125 : 5123, count: I.length, type: 'SCALAR'}) - 1;
  if (!meshes.has(g.node)) meshes.set(g.node, []);
  meshes.get(g.node).push({attributes, indices, material: matOf(g.key)});
});
const D = {asset: Object.assign({}, J.asset, {generator: (J.asset.generator || '') + ' · tools/glb_light.js'}), scene: 0, scenes: [{nodes: [...meshes.keys()].map((_, i) => i)}],
  nodes: [...meshes.keys()].map((name, i) => ({name, mesh: i})), meshes: [...meshes].map(([name, primitives]) => ({name, primitives})),
  materials: mats, textures: texs, images: imgs, accessors: accs, bufferViews: views, buffers: [{byteLength: off}]};
['textures', 'images'].forEach(q => { if (!D[q].length) delete D[q]; });
let js = Buffer.from(JSON.stringify(D));
js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
const head = Buffer.alloc(20), mid = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + off, 8); head.writeUInt32LE(js.length, 12); head.write('JSON', 16);
mid.writeUInt32LE(off, 0); mid.write('BIN\0', 4);
fs.writeFileSync(dst, Buffer.concat([head, js, mid, ...chunks]));
const all = J.meshes.reduce((n, m) => n + m.primitives.reduce((a, p) => a + J.accessors[p.indices].count / 3, 0), 0);
console.log(`${dst}: ${all} triangles in the file, ${was} left after drop, ${count.out} seen from outside, ${LEAVES ? count.ajar + ' only through the open doors, ' : ''}${count.hall} only from the hall, ${count.none} hidden, ${more.found} of ${more.faces} big faces found in gaps; ` +
  `${mats.length} materials, ${D.meshes.reduce((n, m) => n + m.primitives.length, 0)} draw calls; ${((Date.now() - t0) / 1000).toFixed(0)} s`);
D.meshes.forEach(m => console.log('  ' + m.name + ': ' + m.primitives.map(p => mats[p.material].name + ' ' + accs[p.indices].count / 3).join(', ')));
