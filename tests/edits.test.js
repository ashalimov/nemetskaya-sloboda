// Tests the LAYER block of index.html (file + user edits) and tools/apply_edits.js.
// Usage: node tests/edits.test.js index.html layer1739.json
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync(process.argv[2], 'utf8');
const cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
const code = cut('/* MATH-BEGIN', '/* MATH-END */') + cut('/* LAYER-BEGIN', '/* LAYER-END */');
const L = new Function('"use strict";\n' + code + '\nreturn {PLAN, parseLayerFile, cleanEdits, mergeLayer, editsText, parseEditsText, editsCount, noEdits, cleanType, BUILTIN_TYPES, KIT, KIT_NUM, TRADES, FAITHS, RIVERS, STREAM_W};')();
const {applyEdits} = require(require('path').resolve('tools/apply_edits.js'));
const raw = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const file = L.parseLayerFile(raw);
let failures = 0;
const sameSet = (a, b) => assert.deepStrictEqual([...a].sort(), [...b].sort());
const topLast = m => m.areas.filter(a => !a.depth).slice(-1)[0].id;      // nested areas are drawn after the top-level ones
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); } };

test('file parses: ids, kinds, rings in plan pixels', () => {
  assert.strictEqual(file.areas.length, raw.f.length);
  assert(file.areas.every(a => /^(a\d+|u[\w-]+)$/.test(a.id) && a.rings[0].length >= 6));
  assert.strictEqual(file.areas[0].rings[0][0], raw.f[0][2][0] / 2);
});

const square = (x, y, s) => [x, y, x + s, y, x + s, y + s, x, y + s];
// areas drawn by hand and already baked into layer1739.json (not automatic, so hiding auto keeps them)
const baked0 = raw.f.map(f => String(f[0])).filter(id => id[0] !== 'a');
const AUTO = raw.f.map(f => String(f[0])).find(id => id[0] === 'a');          // some automatic area still in the file
const sample = {layer1739edits: 1, hideAuto: false, del: [AUTO, 'zzz'], add: [{id: 'u1', k: 'w', rs: [square(900, 600, 20)]}, {id: 'u2', k: 'x', rs: [square(1, 1, 5)]}, {id: 'u3', k: 'o', rs: [[1, 2, 3]]}],
  st: [{id: 's1', n: 'Немецкая', p: [1000, 400, 1010, 450, 1020, 500]}, {id: 's2', n: '', p: [5, 5]}]};

test('clean: drops unknown ids, bad kinds and broken shapes', () => {
  const e = L.cleanEdits(sample, file);
  assert.deepStrictEqual(e.del, [AUTO]);
  assert.deepStrictEqual(e.add.map(a => a.id), ['u1']);
  assert.deepStrictEqual(e.st.map(s => s.id), ['s1']);
  assert.strictEqual(L.editsCount(e), 3);
  assert.deepStrictEqual(L.cleanEdits(null, file), L.noEdits());
});

test('merge: deleted area gone, new area on top, hiding auto keeps only yours', () => {
  const e = L.cleanEdits(sample, file);
  const m = L.mergeLayer(file, e);
  assert(!m.areas.some(a => a.id === AUTO));
  assert.strictEqual(topLast(m), 'u1');                           // the new area is on top of the others
  assert.strictEqual(m.areas.length, file.areas.length);          // −1 deleted, +1 new
  const hidden = L.mergeLayer(file, {...e, hideAuto: true});
  sameSet(hidden.areas.map(a => a.id), [...baked0, 'u1']);        // areas already baked into the file stay
  assert.strictEqual(hidden.streets.find(s => s.id === 's1').n, 'Немецкая');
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
  assert.deepStrictEqual(baked.s.map(s => s[0]), (raw.s || []).map(s => s[0]).concat('s1'));
  const file2 = L.parseLayerFile(baked);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 1);   // only the hideAuto flag remains, which no longer hides anything
  const m = L.mergeLayer(file2, L.cleanEdits(e, file2));
  sameSet(m.areas.map(a => a.id), [...baked0, 'u1']);             // baked user areas are not "automatic"
  assert.strictEqual(topLast(m), 'u1');
  assert.strictEqual(m.areas.find(a => a.id === 'u1').rings[0][0], 900);
});

test('houses keep their kind (type, floors, roof, source); viewpoints keep place and direction; both bake into the file', () => {
  const e = L.cleanEdits({layer1739edits: 1, del: [], st: [],
    add: [{id: 'u5', k: 'h', rs: [square(950, 650, 6)], h: {t: 'euro', fl: 2, rf: 'hip', src: 'doc'}},
          {id: 'u6', k: 'h', rs: [square(970, 650, 6)], h: {t: 'castle', fl: 9}}],
    vp: [{id: 'v1', n: 'У кирхи', p: [960, 700], az: -45}, {id: 'v2', p: [1, 2, 3, 4], az: 0}, {id: 'v3', p: [960, 700], az: 'север'}]}, file);
  assert.deepStrictEqual(e.add[0].h, {t: 'euro', fl: 2, rf: 'hip', src: 'doc'});
  assert.deepStrictEqual(e.add[1].h, {t: 'izba', fl: 1, rf: 'type', src: 'guess'});      // unknown values fall back to defaults (roof «by type»)
  assert.deepStrictEqual(e.vp, [{id: 'v1', n: 'У кирхи', p: [960, 700], az: 315, pt: 0}]);
  assert.strictEqual(L.editsCount(e), 3);
  assert.deepStrictEqual(L.cleanEdits(L.parseEditsText(L.editsText(e)), file), e);
  const m = L.mergeLayer(file, e);
  assert.deepStrictEqual(m.areas.find(a => a.id === 'u5').h.t, 'euro');
  assert.deepStrictEqual(m.views.map(v => [v.id, v.az]), [['v1', 315]]);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e);
  assert.deepStrictEqual(baked.houses.u5, {t: 'euro', fl: 2, rf: 'hip', src: 'doc'});
  assert.deepStrictEqual(baked.vp, [['v1', 'У кирхи', [1920, 1400], 315]]);
  const file2 = L.parseLayerFile(baked);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);                            // all of it is in the file now
  const m2 = L.mergeLayer(file2, L.noEdits());
  assert.deepStrictEqual(m2.areas.find(a => a.id === 'u5').h, {t: 'euro', fl: 2, rf: 'hip', src: 'doc'});
  assert.deepStrictEqual(m2.views, [{id: 'v1', n: 'У кирхи', p: [960, 700], az: 315, pt: 0}]);
  const m3 = L.mergeLayer(file2, L.cleanEdits({layer1739edits: 1, del: ['v1', 'u5']}, file2));  // deleting from the file
  assert.strictEqual(m3.views.length, 0);
  assert(!m3.areas.some(a => a.id === 'u5'));
  const again = applyEdits(JSON.parse(JSON.stringify(baked)), {del: ['v1', 'u5']});
  assert.strictEqual(again.vp, undefined);
  assert.strictEqual(again.houses.u5, undefined);
});

test('«Запомнить вид»: a viewpoint may look up or down; the tilt survives copying and baking, and is clamped', () => {
  const e = L.cleanEdits({layer1739edits: 1, del: [], add: [], st: [],
    vp: [{id: 'v7', n: 'Купол', p: [960, 700], az: 10, pt: 12.4}, {id: 'v8', p: [961, 700], az: 0, pt: -95}, {id: 'v9', p: [962, 700], az: 0, pt: 'вверх'}]}, file);
  assert.deepStrictEqual(e.vp.map(v => v.pt), [12, -60, 0]);
  assert.deepStrictEqual(L.cleanEdits(L.parseEditsText(L.editsText(e)), file), e);
  assert.deepStrictEqual(L.mergeLayer(file, e).views.map(v => v.pt), [12, -60, 0]);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e);
  assert.deepStrictEqual(baked.vp, [['v7', 'Купол', [1920, 1400], 10, 12], ['v8', '', [1922, 1400], 0, -60], ['v9', '', [1924, 1400], 0]]);
  assert.deepStrictEqual(L.parseLayerFile(baked).views.map(v => [v.id, v.pt]), [['v7', 12], ['v8', -60], ['v9', 0]]);
  // moving a baked viewpoint is a deletion plus a new one, like any other change to the file
  const moved = L.cleanEdits({layer1739edits: 1, del: ['v7'], vp: [{id: 'v10', n: 'Купол', p: [970, 705], az: 20, pt: 5}]}, L.parseLayerFile(baked));
  const m = L.mergeLayer(L.parseLayerFile(baked), moved);
  assert.deepStrictEqual(m.views.map(v => [v.id, v.az, v.pt]), [['v8', 0, -60], ['v9', 0, 0], ['v10', 20, 5]]);
});

test('house types: built-ins are complete; bad values fall back; your types and changes survive copying, merging and baking', () => {
  const ids = Object.keys(L.BUILTIN_TYPES);
  assert.deepStrictEqual(ids, ['izba', 'euro', 'artel', 'brick', 'stone', 'barn', 'kazarma', 'mill']);
  // the mill barn: a water wheel at the back, a gate, no windows or chimney; it is never put up conditionally
  assert.deepStrictEqual(ids.filter(id => L.BUILTIN_TYPES[id].wheel !== 'none'), ['mill']);
  const mill = L.BUILTIN_TYPES.mill;
  assert(mill.wheel === 'back' && mill.door === 'gate' && mill.win === 0 && mill.chimney === 'none' && mill.use.length === 0);
  assert.strictEqual(L.cleanType({...mill, wheel: 'front'}, mill).wheel, 'back');      // unknown → the type's own
  for (const id of ids) {
    const t = L.BUILTIN_TYPES[id];
    assert.deepStrictEqual(L.cleanType(t, t), t, id + ' is already clean');
    for (const [k, list] of Object.entries(L.KIT)) assert(list.includes(t[k]), id + '.' + k);
    for (const [k, [lo, hi]] of Object.entries(L.KIT_NUM)) assert(t[k] >= lo && t[k] <= hi, id + '.' + k);
  }
  const bad = L.cleanType({n: '  Мой амбар  ', walls: 'glass', roof: 'mansard', pitch: 99, win: '0.6', fh: null, wc: 'red', rc: '#ABCDEF', use: ['yard', 'moon'], extra: 1});
  assert.strictEqual(bad.n, 'Мой амбар');
  assert.strictEqual(bad.walls, 'logs');                 // unknown material → base (izba-like)
  assert.strictEqual(bad.roof, 'mansard');
  assert.strictEqual(bad.pitch, 60);                     // clamped
  assert.strictEqual(bad.win, 0.6);
  assert.strictEqual(bad.fh, 2.7);                       // null → base
  assert.strictEqual(bad.wc, '#8b6b47');
  assert.strictEqual(bad.rc, '#abcdef');
  assert.deepStrictEqual(bad.use, ['yard']);
  assert(!('extra' in bad));
  const mine = {...L.BUILTIN_TYPES.izba, n: 'Изба с резьбой', shutters: 'open', use: []};
  const e = L.cleanEdits({layer1739edits: 1, types: {
    tq1w2e3: mine,                                       // your own type
    euro: {...L.BUILTIN_TYPES.euro, cover: 'thatch'},    // a changed built-in
    izba: L.BUILTIN_TYPES.izba,                          // unchanged built-in: not an edit
    castle: mine, tx: mine,                              // bad ids
    t0000ff: 'дом', t0000fe: null                        // garbage; deleting what is not in the file
  }, add: [{id: 'u9', k: 'h', rs: [square(950, 650, 6)], h: {t: 'tq1w2e3', fl: 2}}]}, file);
  assert.deepStrictEqual(Object.keys(e.types), ['tq1w2e3', 'euro']);
  assert.strictEqual(e.types.euro.cover, 'thatch');
  assert.strictEqual(e.add[0].h.t, 'tq1w2e3');
  assert.strictEqual(L.editsCount(e), 3);
  assert.deepStrictEqual(L.cleanEdits(L.parseEditsText(L.editsText(e)), file), e);
  const m = L.mergeLayer(file, e);
  assert.strictEqual(m.types.tq1w2e3.n, 'Изба с резьбой');
  assert.strictEqual(m.types.euro.cover, 'thatch');
  assert.strictEqual(m.types.brick.walls, 'brick');       // untouched built-ins are there too
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e);
  const inFile = Object.keys(raw.types || {});                                   // types already baked into layer1739.json stay
  sameSet(Object.keys(baked.types), [...new Set([...inFile, 'tq1w2e3', 'euro'])]);
  const file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(file2.types.tq1w2e3, e.types.tq1w2e3);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);                  // all of it is in the file now
  // removing your type from the file, and returning a built-in to its original look
  const e2 = L.cleanEdits({layer1739edits: 1, types: {tq1w2e3: null, euro: null}}, file2);
  assert.deepStrictEqual(e2.types, {tq1w2e3: null, euro: null});
  const m2 = L.mergeLayer(file2, e2);
  assert(!m2.types.tq1w2e3);
  assert.deepStrictEqual(m2.types.euro, L.BUILTIN_TYPES.euro);
  const baked2 = applyEdits(JSON.parse(JSON.stringify(baked)), e2);
  const rest = inFile.filter(id => id !== 'euro' && id !== 'tq1w2e3');
  if (rest.length) sameSet(Object.keys(baked2.types), rest);
  else assert.strictEqual(baked2.types, undefined);                             // nothing left — no "types" in the file
  const m3 = L.mergeLayer(L.parseLayerFile(baked2), L.noEdits()).types;
  sameSet(Object.keys(m3), [...new Set([...Object.keys(L.BUILTIN_TYPES), ...rest])]);   // your own types already in the file stay
  for (const id of Object.keys(m3)) assert.deepStrictEqual(m3[id], rest.includes(id) ? file.types[id] : L.BUILTIN_TYPES[id], id);
});

test('a house of its own: the design is kept whole, survives copying, merging and baking, and does not touch the type', () => {
  const own = Object.assign({}, L.BUILTIN_TYPES.izba, {walls: 'brick', wc: '#9e4b36', roof: 'hip', pitch: 33, use: ['village'], bogus: 1});
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'uown1', k: 'h', rs: [square(950, 600, 4)], h: {t: 'izba', fl: 2, rf: 'type', src: 'guess', d: own}},
    {id: 'uown2', k: 'h', rs: [square(960, 600, 4)], h: {t: 'izba', fl: 1, rf: 'type', src: 'guess', d: 'junk'}}]}, file);
  const h1 = e.add[0].h, h2 = e.add[1].h;
  assert.strictEqual(h1.d.walls, 'brick');
  assert.strictEqual(h1.d.pitch, 33);
  assert.deepStrictEqual(h1.d.use, []);                                          // a single house is never put anywhere by itself
  assert(!('bogus' in h1.d));
  assert(!('d' in h2));                                                          // not a design — the house simply follows its type
  assert.deepStrictEqual(Object.keys(e.types), []);                              // the izba type is untouched
  const m = L.mergeLayer(file, e), a1 = m.areas.find(a => a.id === 'uown1');
  assert.deepStrictEqual(a1.h.d, h1.d);
  assert.deepStrictEqual(m.types.izba, file.types.izba || L.BUILTIN_TYPES.izba);
  const again = L.cleanEdits(L.parseEditsText('text ' + L.editsText(e) + ' text'), file);
  assert.deepStrictEqual(again.add[0].h, h1);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(file2.areas.find(a => a.id === 'uown1').h, h1);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
});

test('which houses an area gets: chosen types survive merging and baking; «как обычно» undoes a choice; a gone area forgets it', () => {
  const v = file.areas.find(a => a.k === 'v'), b = file.areas.find(a => a.k === 'b');
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'umix1', k: 'v', rs: [square(900, 650, 30)]}],
    mix: {[v.id]: ['izba', 'barn', 'izba', 'BAD', 'tq1w2e3'], umix1: ['brick'], [b.id]: [], nosuch: ['izba']}}, file);
  assert.deepStrictEqual(e.mix, {[v.id]: ['izba', 'barn', 'tq1w2e3'], umix1: ['brick']});   // duplicates and bad ids dropped; empty over nothing — no edit
  assert.strictEqual(L.editsCount(e), 1 + 2);
  const m = L.mergeLayer(file, e);
  assert.deepStrictEqual(m.areas.find(a => a.id === v.id).mix, ['izba', 'barn', 'tq1w2e3']);
  assert.deepStrictEqual(m.areas.find(a => a.id === 'umix1').mix, ['brick']);
  assert.strictEqual(m.areas.find(a => a.id === b.id).mix, file.areas.find(a => a.id === b.id).mix);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(baked.mix[v.id], ['izba', 'barn', 'tq1w2e3']);
  assert.deepStrictEqual(file2.areas.find(a => a.id === 'umix1').mix, ['brick']);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);                  // all of it is in the file now
  // «как обычно» over a choice in the file, and deleting an area with a choice
  const e2 = L.cleanEdits({layer1739edits: 1, mix: {[v.id]: []}, del: ['umix1']}, file2);
  assert.deepStrictEqual(e2.mix, {[v.id]: []});
  assert.strictEqual(L.mergeLayer(file2, e2).areas.find(a => a.id === v.id).mix, null);
  const baked2 = applyEdits(JSON.parse(JSON.stringify(baked)), e2);
  const rest = Object.fromEntries(Object.entries(raw.mix || {}).filter(([id]) => id !== v.id));
  assert.deepStrictEqual(baked2.mix, Object.keys(rest).length ? rest : undefined);   // only the file's own other choices are left
});

test('roads, crops and bridges: kept through cleaning, merging and baking; bad values become the plain ones; deleting works', () => {
  const o = file.areas.find(a => a.k === 'o');
  const e = L.cleanEdits({layer1739edits: 1,
    st: [{id: 'sr1', n: 'Мощёная', p: [900, 600, 930, 600], r: 'stone'}, {id: 'sr2', n: '', p: [900, 620, 930, 620], r: 'asphalt'}, {id: 'sr3', p: [900, 640, 930, 640], r: 'planks'}],
    add: [{id: 'uog1', k: 'o', rs: [square(950, 650, 20)]}],
    crop: {uog1: 'cabbage', [o.id]: 'potato', sr1: 'peas', nosuch: 'tomato', [file.areas.find(a => a.k === 'v').id]: 'banana'},
    br: [{id: 'bb1', t: 'stone', p: [910, 610, 920, 612]}, {id: 'bb2', t: 'golden', p: [911, 611, 921, 613]}, {id: 'bb3', t: 'log', p: [910, 610]}]}, file);
  assert.deepStrictEqual(e.st.map(x => x.r), ['stone', 'earth', 'planks']);       // unknown surface → plain earth
  assert.deepStrictEqual(e.crop, {uog1: 'cabbage', [o.id]: 'potato'});            // a street, a gone area and a bad crop are dropped
  assert.deepStrictEqual(e.br.map(b => [b.id, b.t]), [['bb1', 'stone'], ['bb2', 'log']]);   // unknown kind → log; one end only → dropped
  const m = L.mergeLayer(file, e);
  assert.strictEqual(m.streets.find(x => x.id === 'sr1').r, 'stone');
  raw.s.forEach(s => assert.strictEqual(file.streets.find(x => x.id === s[0]).r, s[3] || 'earth'));   // streets in the file without a surface are earth
  assert.strictEqual(m.areas.find(a => a.id === 'uog1').crop, 'cabbage');
  assert.strictEqual(m.areas.find(a => a.id === o.id).crop, 'potato');
  assert.deepStrictEqual(m.bridges.filter(b => !(file.bridges || []).some(x => x.id === b.id)).map(b => b.id), ['bb1', 'bb2']);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(baked.s.find(x => x[0] === 'sr1').slice(3), ['stone']);
  assert.deepStrictEqual(baked.s.find(x => x[0] === 'sr2').length, 3);          // earth is not written
  assert.strictEqual(file2.streets.find(x => x.id === 'sr3').r, 'planks');
  assert.strictEqual(file2.areas.find(a => a.id === o.id).crop, 'potato');
  const own = b => !(file.bridges || []).some(x => x.id === (b.id || b[0]));     // bridges of the test, not those already in the file
  assert.deepStrictEqual(file2.bridges.filter(own).map(b => [b.id, b.t, b.p.map(Math.round)]), [['bb1', 'stone', [910, 610, 920, 612]], ['bb2', 'log', [911, 611, 921, 613]]]);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
  // «как обычно» over a crop in the file; deleting a bridge from the file
  const e2 = L.cleanEdits({layer1739edits: 1, crop: {[o.id]: ''}, del: ['bb1']}, file2);
  assert.deepStrictEqual(e2.crop, {[o.id]: ''});
  const m2 = L.mergeLayer(file2, e2);
  assert.strictEqual(m2.areas.find(a => a.id === o.id).crop, null);
  assert.deepStrictEqual(m2.bridges.filter(own).map(b => b.id), ['bb2']);
  const baked2 = applyEdits(JSON.parse(JSON.stringify(baked)), e2);
  assert.strictEqual(baked2.crop && baked2.crop[o.id], undefined);
  assert.deepStrictEqual(baked2.br.filter(own).map(b => b[0]), ['bb2']);
  assert.strictEqual(L.parseEditsText(L.editsText(e)).br.length, 2);
});

test('streets: seven kinds of road, the width of the paving; both survive cleaning, merging and baking', () => {
  const kinds = ['earth', 'mud', 'walks', 'stone', 'logs', 'planks', 'split'];
  const e = L.cleanEdits({layer1739edits: 1, st: kinds.map((r, i) => ({id: 'sk' + i, n: '', p: [900.13, 600 + i * 20, 930.26, 600 + i * 20], r, w: 3 + i / 2}))
    .concat([{id: 'swide', p: [900, 800, 930, 800], r: 'stone', w: 40}, {id: 'snone', p: [900, 820, 930, 820], r: 'logs'}])}, file);
  assert.deepStrictEqual(e.st.slice(0, 7).map(s => [s.r, s.w]), kinds.map((r, i) => [r, 3 + i / 2]));
  const m = L.mergeLayer(file, e), at = id => m.streets.find(s => s.id === id);
  assert.strictEqual(at('swide').w, at('sk3') && L.mergeLayer(file, L.cleanEdits({layer1739edits: 1, st: [{id: 's', p: [900, 800, 930, 800], r: 'stone'}]}, file)).streets.find(s => s.id === 's').w);   // a silly width — the usual one of this road
  assert(at('snone').w >= 2);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  kinds.forEach((r, i) => assert.deepStrictEqual([file2.streets.find(s => s.id === 'sk' + i).r, file2.streets.find(s => s.id === 'sk' + i).w], [r, 3 + i / 2]));
  assert(Math.abs(file2.streets.find(s => s.id === 'sk0').pts[0] - 900.13) < 0.06);       // a tenth of a layer unit, about 17 cm
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);                            // the browser it came from has nothing left
});

test('bridges: a humped wooden one, a plank walkway and the arches of a stone one survive cleaning, merging and baking; arches only on stone, 1 to 7', () => {
  const e = L.cleanEdits({layer1739edits: 1, br: [
    {id: 'bs5', t: 'stone', n: 5, p: [900, 600, 940, 600]},
    {id: 'bs0', t: 'stone', p: [900, 610, 940, 610]},
    {id: 'bs9', t: 'stone', n: 9, p: [900, 620, 940, 620]},        // too many — by length
    {id: 'bh', t: 'hump', n: 3, p: [900, 630, 920, 630]},           // a wooden one has no arches
    {id: 'bp', t: 'planks', p: [900, 640, 910, 640]},
    {id: 'bsx', t: 'stone', n: '4', p: [900, 650, 940, 650]}]}, file);
  const ids = new Set(e.br.map(b => b.id)), mine = b => ids.has(b.id || b[0]);
  assert.deepStrictEqual(e.br.map(b => [b.id, b.t, b.n]), [['bs5', 'stone', 5], ['bs0', 'stone', undefined], ['bs9', 'stone', undefined],
    ['bh', 'hump', undefined], ['bp', 'planks', undefined], ['bsx', 'stone', 4]]);
  const want = [['bs5', 'stone', 5], ['bs0', 'stone', 0], ['bs9', 'stone', 0], ['bh', 'hump', 0], ['bp', 'planks', 0], ['bsx', 'stone', 4]];
  assert.deepStrictEqual(L.mergeLayer(file, e).bridges.filter(mine).map(b => [b.id, b.t, b.n]), want);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(baked.br.find(b => b[0] === 'bs5').slice(3), [5]);         // arches are written only when chosen
  assert.deepStrictEqual(baked.br.find(b => b[0] === 'bh').length, 3);
  assert.deepStrictEqual(file2.bridges.filter(mine).map(b => [b.id, b.t, b.n]), want);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
  assert.deepStrictEqual(L.parseEditsText(L.editsText(e)).br.find(b => b.id === 'bs5').n, 5);
});

test('a plank walkway may bend: several points survive cleaning, merging and baking; other bridges keep two ends; at most 60 points', () => {
  const bend = [830, 802, 839, 817.5, 864.5, 817, 880, 840];
  const e = L.cleanEdits({layer1739edits: 1, br: [
    {id: 'bw', t: 'planks', p: bend},
    {id: 'bw2', t: 'planks', p: [900, 600, 910, 600]},
    {id: 'blog3', t: 'log', p: [900, 610, 905, 615, 910, 610]},                     // a straight bridge with a bend — dropped
    {id: 'bodd', t: 'planks', p: [900, 620, 905, 625, 910]},                         // half a point — dropped
    {id: 'bmany', t: 'planks', p: Array.from({length: 122}, (_, i) => i % 2 ? 700 : 800 + i)},   // 61 points — dropped
    {id: 'b60', t: 'planks', p: Array.from({length: 120}, (_, i) => i % 2 ? 700 : 800 + i)}]}, file);
  assert.deepStrictEqual(e.br.map(b => [b.id, b.p.length / 2]), [['bw', 4], ['bw2', 2], ['b60', 60]]);
  const ids = new Set(e.br.map(b => b.id)), mine = b => ids.has(b.id || b[0]);
  assert.deepStrictEqual(L.mergeLayer(file, e).bridges.find(b => b.id === 'bw').p, bend);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(baked.br.find(b => b[0] === 'bw')[2], bend.map(x => Math.round(x * 2)));
  assert.deepStrictEqual(file2.bridges.filter(mine).map(b => [b.id, b.t, b.p]), [['bw', 'planks', bend], ['bw2', 'planks', [900, 600, 910, 600]],
    ['b60', 'planks', e.br[2].p]]);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
  /* in the file: a bent stone bridge is not read, a bent walkway is */
  const f3 = L.parseLayerFile({q: 2, f: [], br: [['bx', 'stone', [1800, 1200, 1820, 1210, 1840, 1200]], ['by', 'planks', [1800, 1200, 1820, 1210, 1840, 1200]]]});
  assert.deepStrictEqual(f3.bridges.map(b => [b.id, b.p.length / 2]), [['by', 3]]);
  assert(file.bridges.some(b => b.t === 'planks' && b.p.length > 4), 'the layer has a bent walkway');
});

test('a dam: a line of several points like a walkway; it survives cleaning, merging and baking, and has no arches', () => {
  const line = [833, 939, 870, 896, 920, 850, 950, 821.5];
  const e = L.cleanEdits({layer1739edits: 1, br: [{id: 'bd1', t: 'dam', n: 3, p: line}, {id: 'bd2', t: 'dam', p: [900, 600, 910, 600]}]}, file);
  assert.deepStrictEqual(e.br.map(b => [b.id, b.t, b.p.length / 2, b.n]), [['bd1', 'dam', 4, undefined], ['bd2', 'dam', 2, undefined]]);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(baked.br.find(b => b[0] === 'bd1'), ['bd1', 'dam', line.map(x => Math.round(x * 2))]);
  assert.deepStrictEqual(file2.bridges.find(b => b.id === 'bd1').p, line);
  assert.strictEqual(file2.bridges.find(b => b.id === 'bd1').n, 0);
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
  assert.strictEqual(file.bridges.find(b => b.id === 'bzavod1').t, 'dam', 'the long line over the backwater is a dam');
});

test('gone: what merged or went away while baking does not come back from a browser\'s old edits', () => {
  const f = L.parseLayerFile({q: 2, f: [], br: [['bkeep', 'planks', [1800, 1200, 1840, 1200, 1860, 1220]]], gone: ['bgone']});
  assert.deepStrictEqual(f.gone, ['bgone']);
  const e = L.cleanEdits({layer1739edits: 1, del: ['bgone', 'bkeep'], br: [{id: 'bgone', t: 'planks', p: [919.5, 600, 930, 600]}, {id: 'bnew', t: 'log', p: [900, 600, 910, 600]}]}, f);
  assert.deepStrictEqual(e.br.map(b => b.id), ['bnew']);
  assert.deepStrictEqual(e.del, ['bkeep']);                                       // a gone id is no edit to delete
  const baked = applyEdits({q: 2, f: [], br: [['bkeep', 'planks', [1800, 1200, 1840, 1200]]], gone: ['bgone']},
    {br: [{id: 'bgone', t: 'planks', p: [919.5, 600, 930, 600]}, {id: 'bnew', t: 'log', p: [900, 600, 910, 600]}]});
  assert.deepStrictEqual(baked.br.map(b => b[0]), ['bkeep', 'bnew']);
  /* the layer: the two pieces of the walkway by the backwater are one now, and the old pieces from a browser are dropped */
  const old = L.cleanEdits({layer1739edits: 1, br: [{id: 'bmxuxmhysrsbv', t: 'planks', p: [829.9, 802.1, 839.2, 817.4]},
    {id: 'bmxuxmmfocd0d', t: 'planks', p: [839.2, 817.4, 864.4, 816.8]}]}, file);
  assert.deepStrictEqual(old.br, []);
  assert.strictEqual(file.bridges.find(b => b.id === 'bmxuxmhysrsbv').p.length, 6);
});

test('masters\' houses and quarters: a garden and a sign in a type; a quarter\'s trade and apothecary herbs survive cleaning, merging and baking', () => {
  const artel = L.BUILTIN_TYPES.artel;
  assert.strictEqual(artel.garden, 'flowers');
  assert.strictEqual(artel.sign, 'any');
  assert.deepStrictEqual(artel.use, ['sloboda']);
  assert(['izba', 'euro', 'brick', 'stone', 'barn', 'kazarma'].every(id => L.BUILTIN_TYPES[id].garden === 'none' && L.BUILTIN_TYPES[id].sign === 'none'));
  // an old type without the new fields keeps working: they come from the base
  const old = L.cleanType({n: 'Старый', walls: 'board'}, L.BUILTIN_TYPES.izba);
  assert.strictEqual(old.garden, 'none');
  const own = L.cleanType(Object.assign({}, artel, {sign: 'jeweler', garden: 'roses'}), artel);
  assert.strictEqual(own.sign, 'jeweler');
  assert.strictEqual(own.garden, 'flowers');                                     // unknown value → base
  assert.strictEqual(L.cleanType({sign: 'banker'}, artel).sign, 'any');
  assert.strictEqual(L.TRADES.length, 11);
  // a house of this type, a quarter of such houses, a changed «Дом мастера» — all survive cleaning (the id is a built-in one)
  const ea = L.cleanEdits({layer1739edits: 1, add: [{id: 'uh9', k: 'h', rs: [square(950, 650, 4)], h: {t: 'artel', fl: 2, rf: 'type', src: 'guess'}}],
    mix: {[file.areas.find(a => a.k === 'v').id]: ['artel', 'euro']}, types: {artel: Object.assign({}, artel, {sign: 'baker'})}}, file);
  assert.strictEqual(ea.add[0].h.t, 'artel');
  assert.deepStrictEqual(Object.values(ea.mix)[0], ['artel', 'euro']);
  assert.strictEqual(ea.types.artel.sign, 'baker');
  const v = file.areas.find(a => a.k === 'v'), b = file.areas.find(a => a.k === 'b'), o = file.areas.find(a => a.k === 'o');
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'uq1', k: 'v', rs: [square(950, 650, 20)]}],
    trade: {uq1: 'tanner', [v.id]: 'jeweler', [b.id]: 'banker', nosuch: 'baker'}, crop: {[o.id]: 'herbs'}}, file);
  assert.deepStrictEqual(e.trade, {uq1: 'tanner', [v.id]: 'jeweler'});          // unknown trade → «разные», as in the file — no edit; gone area dropped
  assert.strictEqual(L.editsCount(e), 1 + 2 + 1);
  const m = L.mergeLayer(file, e);
  assert.strictEqual(m.areas.find(a => a.id === 'uq1').trade, 'tanner');
  assert.strictEqual(m.areas.find(a => a.id === v.id).trade, 'jeweler');
  assert.strictEqual(m.areas.find(a => a.id === o.id).crop, 'herbs');
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(baked.trade, {uq1: 'tanner', [v.id]: 'jeweler'});
  assert.strictEqual(file2.areas.find(a => a.id === v.id).trade, 'jeweler');
  assert.strictEqual(file2.areas.find(a => a.id === o.id).crop, 'herbs');
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);                   // baked edits are not counted twice
  const e2 = L.cleanEdits({layer1739edits: 1, trade: {[v.id]: ''}, del: ['uq1']}, file2);
  const baked2 = applyEdits(JSON.parse(JSON.stringify(baked)), e2);
  assert.strictEqual(baked2.trade, undefined);                                   // «разные» over the file, and a deleted quarter forgets its trade
  assert.strictEqual(L.parseEditsText(L.editsText(e)).trade.uq1, 'tanner');
});

test('a market: a new kind of area survives cleaning, merging and baking; an unknown kind is dropped', () => {
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'ut1', k: 't', rs: [square(990, 700, 15)]}, {id: 'ux1', k: 'x', rs: [square(990, 740, 5)]}]}, file);
  assert.deepStrictEqual(e.add.map(a => [a.id, a.k]), [['ut1', 't']]);
  assert.strictEqual(L.mergeLayer(file, e).areas.find(a => a.id === 'ut1').k, 't');
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.strictEqual(file2.areas.find(a => a.id === 'ut1').k, 't');
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
});

test('a pier: a landing stage is a kind of area too and survives cleaning, merging and baking', () => {
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'ud1', k: 'd', rs: [square(620, 388, 6)]}]}, file);
  assert.deepStrictEqual(e.add.map(a => [a.id, a.k]), [['ud1', 'd']]);
  assert.strictEqual(L.mergeLayer(file, e).areas.find(a => a.id === 'ud1').k, 'd');
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.strictEqual(file2.areas.find(a => a.id === 'ud1').k, 'd');
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
});

test('barracks: a kind of area that survives cleaning, merging and baking; the barracks type has rooms in a row, others one entrance', () => {
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'uk1', k: 'k', rs: [square(1480, 470, 20)]}]}, file);
  assert.deepStrictEqual(e.add.map(a => [a.id, a.k]), [['uk1', 'k']]);
  assert.strictEqual(L.mergeLayer(file, e).areas.find(a => a.id === 'uk1').k, 'k');
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.strictEqual(file2.areas.find(a => a.id === 'uk1').k, 'k');
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
  const kz = L.BUILTIN_TYPES.kazarma;
  assert.strictEqual(kz.entry, 'rooms');
  assert(kz.w >= 25 && kz.w <= L.KIT_NUM.w[1] && kz.d === 8.5 && kz.fl === '1' && kz.walls === 'logs');      // 12 сажен × 4 сажени, один этаж
  assert(Object.keys(L.BUILTIN_TYPES).filter(id => id !== 'kazarma').every(id => L.BUILTIN_TYPES[id].entry === 'one'));
  assert.strictEqual(L.cleanType({n: 'Старый', walls: 'board'}, L.BUILTIN_TYPES.izba).entry, 'one');   // an old type without the field
  assert.strictEqual(L.cleanType({entry: 'tunnel'}, kz).entry, 'rooms');                                 // unknown value → base
  const h = L.cleanEdits({layer1739edits: 1, add: [{id: 'uh9', k: 'h', rs: [square(1490, 480, 6)], h: {t: 'kazarma', fl: 1, rf: 'type', src: 'doc'}}]}, file);
  assert.strictEqual(L.mergeLayer(file, h).areas.find(a => a.id === 'uh9').h.t, 'kazarma');             // a house of this type
});

test('churches of four faiths: the faith of a church area survives cleaning, merging and baking; only churches have one', () => {
  assert.deepStrictEqual(L.FAITHS, ['lutheran', 'catholic', 'reformed']);         // Orthodox is the usual one: no value
  const c = file.areas.find(a => a.k === 'c' && !a.faith), v = file.areas.find(a => a.k === 'v');
  assert(c, 'the file has an Orthodox church area');
  const own = f => Object.fromEntries(Object.entries(f || {}).filter(([id]) => id === 'uc1' || id === 'uc2' || id === c.id));
  assert.strictEqual(c.faith, null);
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'uc1', k: 'c', rs: [square(960, 660, 6)]}, {id: 'uc2', k: 'c', rs: [square(980, 660, 6)]}],
    faith: {uc1: 'lutheran', uc2: 'pagan', [c.id]: 'reformed', [v.id]: 'catholic', nosuch: 'catholic'}}, file);
  // an unknown faith is Orthodox, as with no edit; a gone area is dropped; a settlement keeps the edit, but has no faith on the map
  assert.deepStrictEqual(e.faith, {uc1: 'lutheran', [c.id]: 'reformed', [v.id]: 'catholic'});
  const m = L.mergeLayer(file, e);
  assert.strictEqual(m.areas.find(a => a.id === 'uc1').faith, 'lutheran');
  assert.strictEqual(m.areas.find(a => a.id === 'uc2').faith, null);
  assert.strictEqual(m.areas.find(a => a.id === c.id).faith, 'reformed');
  assert.strictEqual(m.areas.find(a => a.id === v.id).faith, null);
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.deepStrictEqual(own(baked.faith), {uc1: 'lutheran', [c.id]: 'reformed'});   // a settlement does not keep a faith in the file
  assert.strictEqual(file2.areas.find(a => a.id === 'uc1').faith, 'lutheran');
  assert.strictEqual(file2.areas.find(a => a.id === c.id).faith, 'reformed');
  assert.strictEqual(L.editsCount(L.cleanEdits(Object.assign({}, e, {faith: {uc1: 'lutheran', [c.id]: 'reformed'}}), file2)), 0);
  const e2 = L.cleanEdits({layer1739edits: 1, faith: {[c.id]: ''}, del: ['uc1']}, file2);
  assert.deepStrictEqual(e2.faith, {[c.id]: ''});                                // back to Orthodox over the file
  assert.deepStrictEqual(own(applyEdits(JSON.parse(JSON.stringify(baked)), e2).faith), {});
  assert.strictEqual(L.parseEditsText(L.editsText(e)).faith.uc1, 'lutheran');
});

test('streams: every line of the file parses; river parts with notes and approximate ones, a new brook, a moved and a deleted part survive cleaning, merging and baking', () => {
  // настоящий файл: все русла читаются
  assert.strictEqual(file.streams.length, (raw.rv || []).length);
  assert(file.streams.every(r => r.pts.length >= 4 && r.id[0] === 'r' && L.STREAM_W.includes(r.w)));
  // дальше — свои участки русла вместо настоящих, чтобы проверка не зависела от того, как реки нарисованы сейчас
  const raw0 = Object.assign(JSON.parse(JSON.stringify(raw)), {rv: [
    ['rch1', 'chechera', [1800, 900, 1820, 940, 1830, 990], 5],
    ['rku1', 'kukuy', [2000, 600, 1990, 700], 3, 1],
    ['rku2', 'kukuy', [1990, 700, 1970, 800, 1940, 900], 3]]});
  raw0.notes = Object.assign({}, raw0.notes, {rch1: 'Русло — по плану 1739 года', rku1: 'Этот участок примерный'});
  const file0 = L.parseLayerFile(raw0), fr = file0.streams, ch = fr.find(r => r.id === 'rch1'), kukuy = fr.find(r => r.id === 'rku1');
  assert(ch && ch.pl === 'chechera' && ch.w === L.RIVERS.chechera && !ch.dash && ch.note === 'Русло — по плану 1739 года');
  assert(kukuy && kukuy.dash && kukuy.w === 3 && kukuy.note === 'Этот участок примерный');
  assert.deepStrictEqual(Array.from(fr.find(r => r.id === 'rku2').pts), [995, 350, 985, 400, 970, 450]);
  const e = L.cleanEdits({layer1739edits: 1, del: [kukuy.id], rv: [
    {id: 'rb1', pl: '', p: [905, 485, 930, 470, 945, 468], w: 2},                  // безымянный ручей
    {id: 'rk1', pl: 'kukuy', p: Array.from(kukuy.pts).map(x => x + 1), w: 3, dash: true},   // тот же участок Кукуя, сдвинутый (копией)
    {id: 'rb2', pl: 'neva', p: [900, 500, 910, 505], w: 4},                         // неизвестная река → ручей; ширина не из списка → 2 м
    {id: 'rb3', pl: 'chechera', p: [900, 500, 910, 505], w: 'x', dash: 'yes'},      // ширина по умолчанию — как у Чечёры; dash только true
    {id: 'rb4', pl: '', p: [900, 500]},                                            // одна точка — не линия
    {id: ch.id, pl: 'chechera', p: [900, 500, 910, 505], w: 5}]}, file0);         // номер из файла — не новая линия
  assert.deepStrictEqual(e.rv.map(r => [r.id, r.pl, r.w, !!r.dash]), [['rb1', '', 2, false], ['rk1', 'kukuy', 3, true], ['rb2', '', 2, false], ['rb3', 'chechera', 5, false]]);
  assert.deepStrictEqual(e.del, [kukuy.id]);
  assert.strictEqual(L.editsCount(e), 5);
  const m = L.mergeLayer(file0, e), mine = r => ['rb1', 'rk1', 'rb2', 'rb3'].includes(r.id);
  assert(!m.streams.some(r => r.id === kukuy.id) && m.streams.some(r => r.id === 'rku2'));
  assert.deepStrictEqual(m.streams.filter(mine).map(r => [r.id, r.pl, r.w, r.dash, r.note]),
    [['rb1', '', 2, false, ''], ['rk1', 'kukuy', 3, true, ''], ['rb2', '', 2, false, ''], ['rb3', 'chechera', 5, false, '']]);
  assert.strictEqual(m.streams.find(r => r.id === 'rk1').pts[0], kukuy.pts[0] + 1);
  // запекание: новые строки в rv, удалённая — вместе с пояснением; потом те же правки в браузере — уже внесены
  const baked = applyEdits(JSON.parse(JSON.stringify(raw0)), e), file2 = L.parseLayerFile(baked);
  assert(!baked.rv.some(r => r[0] === kukuy.id) && !(kukuy.id in (baked.notes || {})));
  assert.deepStrictEqual(baked.rv.find(r => r[0] === 'rk1').slice(3), [3, 1]);   // ширина и «примерный»
  assert.deepStrictEqual([baked.rv.find(r => r[0] === 'rb1')[1]].concat(baked.rv.find(r => r[0] === 'rb1').slice(3)), ['', 2]);
  assert.strictEqual(baked.notes[ch.id], ch.note);                              // пояснение к Чечёре на месте
  assert.deepStrictEqual(file2.streams.filter(mine).map(r => [r.id, r.pl, r.w, r.dash, Array.from(r.pts, Math.round)]),
    m.streams.filter(mine).map(r => [r.id, r.pl, r.w, r.dash, Array.from(r.pts, Math.round)]));
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);
  assert.deepStrictEqual(L.parseEditsText(L.editsText(e)).rv.map(r => r.id), ['rb1', 'rk1', 'rb2', 'rb3']);
  // убрать свои ручьи из файла — остаются только прежние участки русла
  const e2 = L.cleanEdits({layer1739edits: 1, del: ['rb1', 'rk1', 'rb2', 'rb3']}, file2);
  assert.deepStrictEqual(applyEdits(JSON.parse(JSON.stringify(baked)), e2).rv.map(r => r[0]), ['rch1', 'rku2']);
});

test('the Yauza pond: own yards, a birch grove, fish cages, notes on bridges and streets; baking keeps them and drops those of deleted things', () => {
  const pond = id => file.areas.find(a => a.id === id);
  assert(pond('umill').own && pond('ubakhart').own && !file.areas.some(a => a.own && a.k !== 'v'), 'yards with drawn houses only');
  assert.strictEqual(pond('ubakbirch').grove, 'birch');
  assert.strictEqual(pond('ubakorchard').grove, null);
  assert.strictEqual(pond('ubakpier').fish, 2);
  assert(['umillA', 'umillB'].every(id => pond(id).h.t === 'mill' && pond(id).h.src === 'guess'), 'two mill barns, as in the inventory of 1719');
  assert(file.bridges.find(b => b.id === 'bzavod1').note.startsWith('Линия 2'));
  assert(file.streets.find(s => s.id === 'smillgate').note.length > 0);
  // the dam ends where the walkway bends, the walkway runs from shore to shore, the crossing is where the site's owner drew it
  const br = id => file.bridges.find(b => b.id === id).p;
  assert.deepStrictEqual(br('bzavod1').slice(-2), [944.5, 828.5]);
  assert(br('bzavod2').join().includes('944.5,828.5'), 'the dam meets a vertex of the walkway');
  assert.deepStrictEqual([br('bzavod2').slice(0, 2), br('bzavod2').slice(-2)], [[818.5, 815], [950, 821.5]]);
  assert.deepStrictEqual(br('bmxyywc2vkes5'), [833, 939, 887.5, 949.5]);
  // merging keeps them; edits from a browser do not carry them
  const m = L.mergeLayer(file, L.cleanEdits({layer1739edits: 1, mix: {umill: ['izba']}}, file));
  assert(m.areas.find(a => a.id === 'umill').own && m.areas.find(a => a.id === 'ubakbirch').grove === 'birch');
  // baking: deleting the pier, the walkway and the gate track takes away their fish cages and notes; the rest stays
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), L.cleanEdits({layer1739edits: 1, del: ['ubakpier', 'bbakwalk', 'smillgate', 'umill']}, file));
  assert(!('fish' in baked) && !('bbakwalk' in baked.notes) && !('smillgate' in baked.notes) && !('umill' in baked.notes));
  assert.deepStrictEqual(baked.own, ['ubakhart']);
  assert.deepStrictEqual(baked.grove, raw.grove);
  assert(baked.grove.ubakbirch === 'birch' && baked.grove['uvs*'] === 'bosk' && baked.era['svs*'] === 'later' && baked.notes['uvs*'] && baked.garden && baked.drawn.length === raw.drawn.length, 'the gardens and the marks of their groups stay');
  assert(baked.notes.bzavod1 && baked.notes.bmxyywc2vkes5, 'notes of bridges stay');
  const kept = applyEdits(JSON.parse(JSON.stringify(raw)), L.noEdits());
  assert.deepStrictEqual([kept.own, kept.grove, kept.fish, Object.keys(kept.notes).length], [raw.own, raw.grove, raw.fish, Object.keys(raw.notes).length]);
});

test('when it was: Peter\'s time only, later only or all the time — for areas, houses, streets, bridges and streams; survives cleaning, merging and baking', () => {
  const plain = file.areas.find(a => a.k === 'v' && !a.era && a.id[0] === 'u'), st = file.streets[0], rv = file.streams[0], timed = file.areas.find(a => a.era === 'peter');
  assert(plain && st && rv && timed, 'the layer has what the test needs');
  const e = L.cleanEdits({layer1739edits: 1, add: [{id: 'uera1', k: 'g', rs: [square(900, 650, 20)]}, {id: 'uera2', k: 'h', rs: [square(960, 650, 4)], h: {t: 'izba', fl: 1}}],
    st: [{id: 'sera', n: '', p: [900, 600, 930, 600]}], br: [{id: 'bera', t: 'log', p: [910, 610, 920, 612]}], rv: [{id: 'rera', pl: '', p: [900, 700, 930, 705], w: 2}],
    era: {uera1: 'later', uera2: 'peter', sera: 'later', bera: 'peter', rera: 'later', [plain.id]: 'peter', [st.id]: 'peter', [rv.id]: 'later', [timed.id]: '', nosuch: 'peter', uera9: 'never'}}, file);
  assert.deepStrictEqual(e.era, {uera1: 'later', uera2: 'peter', sera: 'later', bera: 'peter', rera: 'later', [plain.id]: 'peter', [st.id]: 'peter', [rv.id]: 'later', [timed.id]: ''});
  assert.strictEqual(L.editsCount(e), 5 + 9);
  assert.deepStrictEqual(L.cleanEdits({layer1739edits: 1, era: {[timed.id]: 'peter', [plain.id]: 'someday'}}, file).era, {});       // as in the file, or nonsense — no edit
  assert.deepStrictEqual(L.cleanEdits(L.parseEditsText(L.editsText(e)), file), e);
  const has = (m, id) => [m.areas, m.streets, m.bridges, m.streams].some(list => list.some(x => x.id === id));
  const P = L.mergeLayer(file, e, 'peter'), A = L.mergeLayer(file, e, 'all'), both = L.mergeLayer(file, e);
  for (const [id, when] of Object.entries(e.era)) {
    assert(has(both, id), id + ' is there when no time is chosen');
    assert.strictEqual(has(P, id), when !== 'later', id + ' at Peter\'s time');
    assert.strictEqual(has(A, id), when !== 'peter', id + ' in the whole century');
  }
  const baked = applyEdits(JSON.parse(JSON.stringify(raw)), e), file2 = L.parseLayerFile(baked);
  assert.strictEqual(baked.era.uera1, 'later');
  assert(!(timed.id in baked.era), '«всё время» over the file clears the mark');
  assert.strictEqual(L.editsCount(L.cleanEdits(e, file2)), 0);                    // all of it is in the file now
  for (const [id, when] of Object.entries(e.era)) assert.strictEqual(has(L.mergeLayer(file2, L.noEdits(), 'peter'), id), when !== 'later', id + ' baked');
  const gone = applyEdits(JSON.parse(JSON.stringify(baked)), {del: ['uera1', 'sera', 'bera', 'rera']});
  assert(!['uera1', 'sera', 'bera', 'rera'].some(id => id in gone.era), 'deleted things take their time with them');
  assert.strictEqual(applyEdits({q: 2, f: [], era: {ux: 'peter'}}, {}).era, undefined);
});

test('the two times do not cut holes in each other; what is left of a Peter-time area is not «new»', () => {
  const big = {id: 'uq1', k: 'v', rs: [square(100, 100, 60)]}, rest = {id: 'uq2', k: 'v', rs: [square(105, 125, 30)]}, garden = {id: 'uq3', k: 'p', rs: [square(105, 102, 18)]};
  const e = L.cleanEdits({layer1739edits: 1, add: [big, rest, garden], era: {uq1: 'peter', uq2: 'later', uq3: 'later'}}, file);
  const P = L.mergeLayer(file, e, 'peter').areas, A = L.mergeLayer(file, e, 'all').areas, at = (m, id) => m.find(a => a.id === id);
  assert.deepStrictEqual(at(P, 'uq1').cut, []);
  assert(!at(P, 'uq2') && !at(P, 'uq3') && !at(A, 'uq1'));
  assert.strictEqual(at(A, 'uq2').kept, true, 'the same kind on the place of the old one: what is left of it');
  assert(!at(A, 'uq3').kept, 'another kind is new');
});

test('two quarters outlined in a browser before the markup knew about time are in the file now: the copies go away once', () => {
  /* the user's own outlines at the Slobodskoy Palace, read off the photo of his screen of 22 December 2026 */
  const mine = [{id: 'umine1', k: 'v', rs: [[1153.3, 563.7, 1215.9, 563.8, 1214.9, 573.4, 1204.9, 594, 1197.1, 604.2, 1196.1, 610.6, 1150.8, 607.1]]},
    {id: 'umine2', k: 'v', rs: [[1149.5, 614.6, 1195.3, 616.8, 1189.9, 622.9, 1190.4, 644.7, 1188.3, 648.7, 1188.5, 651.2, 1191.7, 657, 1192.9, 660.7, 1192.1, 665.9, 1188.1, 674, 1191.7, 680.3,
      1191.2, 690.4, 1192.2, 704, 1191, 714.1, 1149, 711.8, 1146.5, 646.5]]},
    {id: 'uother', k: 'v', rs: [[1153, 563, 1180, 563, 1180, 580, 1153, 580]]}, {id: 'ukind', k: 'g', rs: [[1153, 563.5, 1216, 564, 1197, 604, 1196, 610.5, 1151, 607]]}];
  const old = L.cleanEdits({layer1739edits: 1, add: mine, mix: {umine1: ['izba'], uother: ['izba']}}, file);
  assert.deepStrictEqual(old.add.map(a => a.id), ['uother', 'ukind']);            // a part of the quarter and another kind stay
  assert.deepStrictEqual(old.mix, {uother: ['izba']});
  assert.deepStrictEqual(L.cleanEdits({...old, add: mine}, file).add.map(a => a.id), mine.map(a => a.id));      // saved once by the new page: from now on nothing is dropped
  const q = file.areas.find(a => a.id === 'umxx9379g6y07');
  assert.strictEqual(q.era, 'peter');
  assert.deepStrictEqual(L.cleanEdits({layer1739edits: 1, add: mine.slice(0, 1), del: ['umxx9379g6y07']}, file).add.map(a => a.id), ['umine1']);   // the file's one is deleted — yours stays
});

/* the picture of the plan was made wider on 28 December 2026: two meadows and a brook that stopped at its old edge go on to the new one.
   Here — as they were drawn: without the new corners */
const OLD_EDGE = 1773.5, drawnThen = {
  umy08s9ktq2oz: r => { const i = r.findIndex((v, k) => k % 2 === 0 && v > OLD_EDGE), n = 2 * r.filter((v, k) => k % 2 === 0 && v > OLD_EDGE).length; return [...r.slice(0, i), 1772, 709, ...r.slice(i + n)]; },
  umy08u9ujtior: r => { const i = r.findIndex((v, k) => k % 2 === 0 && v > OLD_EDGE); return r.slice(0, i); },
  rmxrx32al3rga: r => r.slice(r.findIndex((v, k) => k % 2 === 0 && v <= OLD_EDGE))};
const asDrawn = (id, r) => drawnThen[id] ? drawnThen[id]([...r]) : [...r];

test('the markup sent on 22 December 2026 is in the file as it was drawn, and the browser it came from has nothing of its own left', () => {
  const sent = JSON.parse('{"layer1739edits":1,"hideAuto":false,"del":["umxp8xpf3x8sk","bmxuxof7lfh8f","a98","a97","a94","a104"],"add":[{"id":"umxx8x8fid7ln","k":"v","rs":[[1149.1,711.9,1153.5,715.6,1175.5,708.7,1191,714,1192,704.5,1191,692,1191.5,680.5,1187.5,674,1191,667.5,1192.5,661,1191,656,1188,651.5,1188,648.5,1190,645.5,1189.5,623,1195,616.5,1186.9,615.4,1172.7,615.5,1149.7,614.4,1148.6,619,1148.5,627.7,1148.4,635.4,1147.2,640.2,1146.6,647.5,1145.4,655.8,1146.4,664,1147.7,685.5,1146.8,698,1147.5,706.8]]},{"id":"umxx906422csz","k":"v","rs":[[1054.5,569.5,1060.5,601.5,1101.5,608.5,1143.1,587.1,1141.9,563.2,1097,589.5]]},{"id":"umxx9379g6y07","k":"v","rs":[[1195.7,610.6,1197,604,1204,594.5,1209,582,1214.5,573.5,1216,564,1200,564.4,1185.6,565.4,1169.2,564.1,1154.4,563.3,1153,582.1,1152.7,593.2,1150.8,607.2]]},{"id":"umxyyxs4inbfw","k":"v","rs":[[893.6,939.4,890.3,948.4,900.7,953.6,902.1,961.4,1004.4,1007.7,1015.1,969.1]]},{"id":"umxyyz3su52eg","k":"v","rs":[[1031.7,959.1,1162.1,969,1110.8,1024.8,1017.8,1004.4]]},{"id":"umxyz015e7jum","k":"v","rs":[[1032.4,1013.6,1028,1023.8,935.8,992.5,930.9,1007.3,1066.6,1070.1,1106.2,1030.7]]},{"id":"umxyz1hge0wne","k":"v","rs":[[1059.9,1075.5,929.1,1013.5,921.1,1031.2,933.4,1035.3,911.7,1097.2,998.5,1125,1034.7,1086.3,1047.4,1092.7]]},{"id":"umxyz626rlam6","k":"w","rs":[[869,1129,882,1116.5,895.1,1126.9,910.2,1132.8,923.8,1133.4,941.7,1133.4,955.5,1137.4,965,1132.8,983.3,1130.8,991.3,1134.6,1004.5,1125.1,1011.3,1124.6,1018.8,1118.9,1026.6,1117.6,1032.5,1124.5,1041,1116.9,1051.1,1111.5,1054.8,1117.7,1075.7,1117.4,1081.6,1121.2,1086.4,1128.7,1102.4,1128.7,1114.6,1130.5,1121.5,1135.8,1129.9,1135.7,1132.5,1138,1141.4,1140.2,1148.4,1146.3,1145.8,1147.8,1138.4,1145.4,1128.2,1148.1,1125.4,1151.7,1108.6,1151.1,1100.2,1144.1,1094.6,1144.9,1085.9,1149.1,1079.1,1149.3,1076,1146.7,1071.4,1149.4,1061,1145.1,1054.1,1148.3,1044.6,1143.4,1036.6,1148.3,1026.7,1144.6,1009.5,1144.4,1002.5,1137.5,990.5,1137.4,983.7,1143.5,983.1,1150.6,971.1,1156.3,955.5,1155.9,946.5,1160.2,932.8,1160.1,914.6,1156.6,893.4,1147.6,887,1148.4,879.8,1141.5,878.7,1136.4]]},{"id":"umxyz7ivqpi06","k":"v","rs":[[1144.6,888.1,1143.4,948.9,1245.9,942.8,1241.7,881.3]]}],"st":[],"vp":[],"types":{},"mix":{"umxyyxs4inbfw":["izba"],"umxyyz3su52eg":["izba"],"umxyz015e7jum":["izba"],"umxyz1hge0wne":["izba"],"umxyz7ivqpi06":["izba"]},"crop":{},"trade":{},"faith":{},"br":[{"id":"bmxyywc2vkes5","t":"log","p":[833,939,887.6,949.7]}],"rv":[]}');
  const at = id => file.areas.find(a => a.id === id), half = x => Math.round(x * 2) / 2;
  for (const a of sent.add) {
    const f = at(a.id);
    assert(f && f.k === a.k, a.id + ' is in the file');
    assert.deepStrictEqual([...f.rings[0]], a.rs[0].map(half), a.id + ' has its corners');
    assert.deepStrictEqual(f.mix || [], sent.mix[a.id] || [], a.id + ' has its houses');
  }
  assert(sent.del.every(id => !at(id) && !file.bridges.some(b => b.id === id)), 'what was deleted is not there');
  assert.deepStrictEqual(file.bridges.find(b => b.id === sent.br[0].id).p, sent.br[0].p.map(half));
  /* the two quarters under the Slobodskoy Palace stood there at Peter's time only; the rest is there at any time */
  assert.deepStrictEqual(sent.add.filter(a => at(a.id).era).map(a => [a.id, at(a.id).era]), [['umxx8x8fid7ln', 'peter'], ['umxx9379g6y07', 'peter']]);
  /* as sent (by the page that knew nothing about time) and as the new page has saved it since */
  for (const e of [sent, {...sent, era: {}}, {...sent, add: sent.add.slice(1), era: {}}]) assert.strictEqual(L.editsCount(L.cleanEdits(e, file)), 0);
});

test('the markup sent on 23 December 2026 is in the file as it was drawn; the browser it came from has nothing of its own left', () => {
  const sent = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'pravki-2026-12-23.json'), 'utf8'));
  const at = id => file.areas.find(a => a.id === id), half = x => Math.round(x * 2) / 2, all = [...file.areas, ...file.bridges];
  assert.deepStrictEqual([sent.add.length, sent.br.length, sent.del.length], [64, 6, 38]);
  for (const a of sent.add) {
    const f = at(a.id);
    assert(f && f.k === a.k, a.id + ' is in the file');
    const ring = a.rs[0].map(half);
    if (a.id === 'umy02rq7nlclx') {                                                  /* round the corner of two streets: cut across there, see below */
      const cut = at('uelohugol'), pts = r => Array.from({length: r.length / 2}, (_, i) => r[2 * i] + ' ' + r[2 * i + 1]), P = pts(f.rings[0]), N = pts(cut.rings[0]);
      assert.deepStrictEqual([...new Set([...P, ...N])].filter(x => x !== '1000 334.5').sort(), pts(ring).sort(), 'the two parts have the corners of the whole and one more');
      assert.deepStrictEqual(P.filter(x => N.includes(x)), ['1000 334.5', '1011.5 333'], 'they meet along the cut');
      assert.deepStrictEqual([cut.k, cut.era, cut.proj, f.proj], ['b', 'later', false, true]);
      continue;
    }
    assert.deepStrictEqual(asDrawn(a.id, f.rings[0]), ring, a.id + ' has its corners');
    assert.deepStrictEqual(f.mix || [], sent.mix[a.id] || [], a.id + ' has its houses');
  }
  for (const b of sent.br) {
    const f = file.bridges.find(x => x.id === b.id);
    assert.deepStrictEqual([f.t, f.n, f.p], [b.t, b.n || 0, b.p.map(half)], b.id);
  }
  for (const x of [...sent.add, ...sent.br]) assert.strictEqual(all.find(f => f.id === x.id).era || '', sent.era[x.id] || '', x.id + ' has its time');
  assert(sent.del.every(id => !all.some(f => f.id === id)), 'what was deleted is not there');
  assert.strictEqual(L.editsCount(L.cleanEdits(sent, file)), 0);
  /* the rows of equal houses by the Basmannye are drawn on the plan by project (Sytin): the new outlines keep the mark the old ones had */
  assert.deepStrictEqual(sent.add.filter(a => at(a.id).proj).map(a => a.k).join(''), 'bbbbbbbg');
});

test('the markup sent on 31 December 2026 (the bend of the Yauza, the wooden Palace bridge, roads) is in the file as it was drawn; the browser it came from has nothing of its own left', () => {
  const sent = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'pravki-2026-12-31.json'), 'utf8')), half = x => Math.round(x * 2) / 2, fine = x => Math.round(x * 20) / 20;
  const all = [...file.areas, ...file.streets, ...file.bridges], at = id => all.find(o => o.id === id);
  assert.deepStrictEqual([sent.add.length, sent.st.length, sent.br.length, sent.del.length], [5, 7, 1, 9]);
  for (const a of sent.add) {
    assert.deepStrictEqual([at(a.id).k, [...at(a.id).rings[0]]], [a.k, a.rs[0].map(half)], a.id + ' has its corners');
    assert.deepStrictEqual(at(a.id).mix || [], sent.mix[a.id] || [], a.id + ' has its houses');
  }
  for (const r of sent.st) assert.deepStrictEqual([at(r.id).r, at(r.id).w, [...at(r.id).pts].map(fine)], [r.r, r.w, r.p.map(fine)], r.id);
  assert.deepStrictEqual([at(sent.br[0].id).t, [...at(sent.br[0].id).p]], [sent.br[0].t, sent.br[0].p.map(half)]);
  for (const x of [...sent.add, ...sent.st, ...sent.br]) assert.strictEqual(at(x.id).era || '', sent.era[x.id] || '', x.id + ' has its time');
  assert(sent.del.every(id => !at(id)), 'what was deleted is not there');
  assert(/восточнее/.test(at('umyarb1mohdco').note), 'the card of the river says that the bend is not as on the plan');
  /* where the river bends on the plan there is a meadow now: it meets the river point to point and says itself that it is not as on the plan */
  const lug = at('ulugpetlya'), has = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
  assert.deepStrictEqual([lug.k, lug.off, file.areas.filter(o => o.off).length], ['l', true, 1]);
  assert(/^На плане 1739 года здесь петля Яузы/.test(lug.note), lug.note);
  const pts = r => Array.from({length: r.length / 2}, (_, i) => r[2 * i] + ' ' + r[2 * i + 1]), river = pts(at('umyarb1mohdco').rings[0]);
  assert.strictEqual(pts(lug.rings[0]).filter(q => river.includes(q)).length, 14, 'the new bank is common');
  for (const [x, y] of [[1205, 830], [1215, 800], [1160, 872], [1190, 815]]) assert.deepStrictEqual(file.areas.filter(o => has(o.rings[0], x, y)).map(o => o.id), ['ulugpetlya'], 'meadow at ' + [x, y]);
  for (const [x, y] of [[1190, 790], [1165, 840], [1230, 830], [1150, 800]]) assert(!has(lug.rings[0], x, y), 'not of the meadow: ' + [x, y]);
  assert.strictEqual(L.editsCount(L.cleanEdits(sent, file)), 0);
});

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
