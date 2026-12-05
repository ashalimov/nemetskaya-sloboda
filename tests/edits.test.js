// Tests the LAYER block of index.html (file + user edits) and tools/apply_edits.js.
// Usage: node tests/edits.test.js index.html layer1739.json
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync(process.argv[2], 'utf8');
const cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
const code = cut('/* MATH-BEGIN', '/* MATH-END */') + cut('/* LAYER-BEGIN', '/* LAYER-END */');
const L = new Function('"use strict";\n' + code + '\nreturn {PLAN, parseLayerFile, cleanEdits, mergeLayer, editsText, parseEditsText, editsCount, noEdits};')();
const {applyEdits} = require(require('path').resolve('tools/apply_edits.js'));
const raw = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const file = L.parseLayerFile(raw);
let failures = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); } };

test('file parses: ids, kinds, rings in plan pixels', () => {
  assert.strictEqual(file.areas.length, raw.f.length);
  assert(file.areas.every(a => /^(a\d+|u[\w-]+)$/.test(a.id) && a.rings[0].length >= 6));
  assert.strictEqual(file.areas[0].rings[0][0], raw.f[0][2][0] / 2);
});

const square = (x, y, s) => [x, y, x + s, y, x + s, y + s, x, y + s];
// areas drawn by hand and already baked into layer1739.json (not automatic, so hiding auto keeps them)
const baked0 = raw.f.map(f => String(f[0])).filter(id => id[0] !== 'a');
const sample = {layer1739edits: 1, hideAuto: false, del: ['a3', 'zzz'], add: [{id: 'u1', k: 'w', rs: [square(900, 600, 20)]}, {id: 'u2', k: 'x', rs: [square(1, 1, 5)]}, {id: 'u3', k: 'o', rs: [[1, 2, 3]]}],
  st: [{id: 's1', n: 'Немецкая', p: [1000, 400, 1010, 450, 1020, 500]}, {id: 's2', n: '', p: [5, 5]}]};

test('clean: drops unknown ids, bad kinds and broken shapes', () => {
  const e = L.cleanEdits(sample, file);
  assert.deepStrictEqual(e.del, ['a3']);
  assert.deepStrictEqual(e.add.map(a => a.id), ['u1']);
  assert.deepStrictEqual(e.st.map(s => s.id), ['s1']);
  assert.strictEqual(L.editsCount(e), 3);
  assert.deepStrictEqual(L.cleanEdits(null, file), L.noEdits());
});

test('merge: deleted area gone, new area on top, hiding auto keeps only yours', () => {
  const e = L.cleanEdits(sample, file);
  const m = L.mergeLayer(file, e);
  assert(!m.areas.some(a => a.id === 'a3'));
  assert.strictEqual(m.areas[m.areas.length - 1].id, 'u1');
  assert.strictEqual(m.areas.length, file.areas.length);          // −1 deleted, +1 new
  const hidden = L.mergeLayer(file, {...e, hideAuto: true});
  assert.deepStrictEqual(hidden.areas.map(a => a.id), [...baked0, 'u1']);   // areas already baked into the file stay
  assert.strictEqual(hidden.streets[0].n, 'Немецкая');
});

test('nesting: an area inside another goes on top and cuts a hole in it, whatever the drawing order', () => {
  const big = {id: 'u7', k: 'v', rs: [square(100, 100, 60)]}, small = {id: 'u8', k: 'o', rs: [square(110, 110, 20)]};
  for (const add of [[big, small], [small, big]]) {
    const m = L.mergeLayer(file, {...L.noEdits(), add});
    const ids = m.areas.map(a => a.id), outer = m.areas.find(a => a.id === 'u7'), inner = m.areas.find(a => a.id === 'u8');
    assert(ids.indexOf('u8') > ids.indexOf('u7'), 'inner area is drawn above the outer one');
    assert.strictEqual(inner.parent, 'u7');
    assert.strictEqual(outer.cut.length, 1);
    assert.strictEqual(outer.cut[0], inner.rings[0]);
  }
  const apart = L.mergeLayer(file, {...L.noEdits(), add: [big, {id: 'u9', k: 'o', rs: [square(150, 150, 20)]}]});   // sticks out: not nested
  assert.strictEqual(apart.areas.find(a => a.id === 'u9').parent, null);
  assert(L.mergeLayer(file, L.noEdits()).areas.every(a => a.id[0] !== 'a' || !a.parent || a.parent[0] !== 'a'), 'automatic areas are already cut out of each other');
});

test('export text round-trips, even with chat text around it', () => {
  const e = L.cleanEdits(sample, file);
  const back = L.parseEditsText('Вот мои правки:\n' + L.editsText(e) + '\nспасибо');
  assert.deepStrictEqual(L.cleanEdits(back, file), e);
  assert.strictEqual(L.parseEditsText('нет тут ничего'), null);
});

test('baking into the file, then the same edits in a browser are recognised as done', () => {
  const e = L.cleanEdits({...sample, hideAuto: true}, file);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e);
  assert.deepStrictEqual(baked.f.map(f => f[0]), [...baked0, 'u1']);
  assert.deepStrictEqual(baked.s.map(s => s[0]), ['s1']);
  const file2 = L.parseLayerFile(baked);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 1);   // only the hideAuto flag remains, which no longer hides anything
  const m = L.mergeLayer(file2, L.cleanEdits(e, file2));
  assert.deepStrictEqual(m.areas.map(a => a.id), [...baked0, 'u1']);   // baked user areas are not "automatic"
  assert.strictEqual(m.areas[m.areas.length - 1].rings[0][0], 900);
});

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
