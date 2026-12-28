// Checks layer1739.json («Что было»): structure, bounds, and the kind at a few known places of the plan.
// Usage: node tests/layer.test.js layer1739.json
const fs = require('fs');
const assert = require('assert');

const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const KINDS = new Set(['b', 'c', 'v', 'o', 'g', 'p', 'l', 'h', 'w', 'm', 't', 'd', 'k']);  // v поселение, g сад, p регулярный сад, l луг; o огород, m болото, t рынок и d причал — только ручная разметка
const SHEET = 2016;                                                       // the picture of the plan is this wide; the markup itself ends at the frame of the sheet
// «uvs*» in notes, era and grove speaks of uvs1, uvs2, …
const same = (x, id) => String(x) === id || (id.endsWith('*') && String(x).replace(/\d+$/, '*') === id);
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log('ok   ', name); }
  catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); }
};

// same rule as the page: even-odd over all rings, coordinates stored as half-pixels
function inRing(r, x, y) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const q = d.q || 2, xi = r[i] / q, yi = r[i + 1] / q, xj = r[j] / q, yj = r[j + 1] / q;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// as on the page, the area drawn last (on top) wins
const areaAt = (x, y) => [...d.f].reverse().find(f => f.slice(2).reduce((n, r) => n + inRing(r, x, y), 0) % 2 === 1);
const kindAt = (x, y) => {
  const f = areaAt(x, y);
  return f ? f[1] : null;
};

test('structure: ids, known kinds, closed rings with at least three points, inside the marked box', () => {
  const [x0, y0, x1, y1] = d.box, q = d.q || 2;
  assert.strictEqual(d.v, 2);
  assert.strictEqual(new Set(d.f.map(f => f[0])).size, d.f.length, 'ids must be unique');
  assert(d.f.length > 100, 'too few areas');
  for (const f of d.f) {
    assert(KINDS.has(f[1]), 'unknown kind ' + f[1]);
    for (const r of f.slice(2)) {
      assert(r.length >= 6 && r.length % 2 === 0, 'bad ring');
      for (let i = 0; i < r.length; i += 2) {
        assert(r[i] / q >= 0 && r[i] / q <= SHEET && r[i + 1] / q >= 0 && r[i + 1] / q <= 1410, 'point outside the plan');
        if (String(f[0])[0] === 'a') assert(r[i] / q >= x0 - 1 && r[i] / q <= x1 + 1 && r[i + 1] / q >= y0 - 1 && r[i + 1] / q <= y1 + 1, 'automatic area outside the box');
      }
    }
  }
  const count = k => d.f.filter(f => f[1] === k).length;
  console.log(`      ${d.f.length} areas: поселения ${count('v')}, огороды ${count('o')}, сады ${count('g')}, регулярные сады ${count('p')}, луга ${count('l')}, постройки ${count('b')}, вода ${count('w')}, церкви ${count('c')}, болота ${count('m')}`);
});

test('projected parts (Sytin): listed areas exist; the Basmannye rows and yard-gardens are projected, Немецкая and the right side of Старая Басманная are not', () => {
  const proj = new Set((d.proj || []).map(String));
  for (const id of proj) assert(d.f.some(f => String(f[0]) === id), 'proj for a missing area ' + id);
  const cases = [
    [489.5, 495.5, true, 'ряд домов по Новой Басманной'],
    [831.5, 425.5, true, 'ряд у Разгуляя'],
    [845.5, 463.5, true, 'ряд через улицу от него'],
    [570.5, 578.5, true, 'дворы-сады внутри треугольника Басманных'],
    [724.5, 407.5, true, 'дворы-сады за северным рядом Новой Басманной'],
    [890.5, 402.5, true, 'ряд по Спартаковской'],
    [948.5, 322.5, true, 'ряд по Бакунинской'],
    [1006.5, 330.5, true, 'угол Бакунинской у Елоховской площади'],
    [841.5, 375.5, true, 'ряд по Нижней Красносельской'],
    [1019.5, 371.5, false, 'Немецкая улица'],
    [654.5, 646.5, false, 'правая сторона Старой Басманной'],
    [1000.5, 758.5, false, 'луг у Чечоры'],
  ];
  for (const [x, y, want, what] of cases) {
    const f = areaAt(x, y);
    assert(f, 'no area at ' + what);
    assert.strictEqual(proj.has(String(f[0])), want, what);
  }
});

test('notes point to existing areas, stream parts, bridges or streets', () => {
  for (const [id, t] of Object.entries(d.notes || {})) {
    assert([d.f, d.rv, d.br, d.s].some(L => (L || []).some(x => same(x[0], id))),
      'note for a missing area ' + id);
    assert(typeof t === 'string' && t.length > 0 && t.length < 200, 'bad note for ' + id);
  }
});

// речки и ручьи: [id, река ('' — ручей), точки ×q, ширина в 3D, 1 — примерный участок]
test('streams: unique ids, known rivers and widths, lines of at least two points inside the plan', () => {
  const q = d.q || 2, ids = new Set(), RIVERS = ['chechera', 'kukuy', 'chernogryazka', ''], W = [2, 3, 5, 8];
  for (const r of d.rv || []) {
    assert(typeof r[0] === 'string' && /^r[\w-]+$/.test(r[0]) && !ids.has(r[0]), 'bad or repeated stream id ' + r[0]);
    ids.add(r[0]);
    assert(RIVERS.includes(r[1]), 'unknown river ' + r[1] + ' at ' + r[0]);
    assert(Array.isArray(r[2]) && r[2].length >= 4 && r[2].length % 2 === 0 && r[2].every(Number.isFinite), 'bad points at ' + r[0]);
    assert(r[2].every((x, i) => x >= 0 && x <= (i % 2 ? 1410 : SHEET) * q), 'stream outside the plan: ' + r[0]);
    assert(W.includes(r[3]), 'bad width at ' + r[0]);
    assert(r.length <= 4 || r[4] === 1, 'bad approximate flag at ' + r[0]);
  }
});

test('the rivers of the cards have their lines: Чечёра, Кукуй, Черногрязка', () => {
  const rv = d.rv || [];
  ['chechera', 'kukuy', 'chernogryazka'].forEach(pl => assert(rv.some(r => r[1] === pl), 'no line for ' + pl));
});

// era: 'peter' — only at Peter's time, 'later' — appeared after him; no mark — all the time
const seen = (id, era) => { const v = (d.era || {})[id] || (d.era || {})[id.replace(/\d+$/, '*')]; return !v || v === (era === 'all' ? 'later' : 'peter'); };
test('the two times: marks are known and point to existing things; the Slobodskoy Palace has its garden, and the quarters under it are of Peter\'s time only', () => {
  const ids = new Set([...d.f, ...(d.s || []), ...(d.br || []), ...(d.rv || [])].map(x => String(x[0])));
  for (const [id, v] of Object.entries(d.era || {})) assert((ids.has(id) || [...ids].some(x => same(x, id))) && ['peter', 'later'].includes(v), 'bad time mark ' + id + ': ' + v);
  const at = (x, y, era) => { const f = [...d.f].reverse().find(f => seen(String(f[0]), era) && f.slice(2).reduce((n, r) => n + inRing(r, x, y), 0) % 2 === 1); return f ? f[1] : null; };
  const cases = [
    [1175, 585, 'v', 'p', 'северный квартал — сад'],
    [1185, 625, 'v', 'p', 'край южного квартала — сад'],
    [1155, 600, 'v', 'l', 'дворы у улицы — луг перед дворцом'],
    [1192, 601, 'v', 'l', 'дворы у Яузы — просвет в саду'],
    [1170, 611.5, null, 'p', 'проезд к Яузе — сад'],
    [1170, 690, 'v', 'v', 'южная часть квартала остаётся'],
    [1130, 620, 'v', 'v', 'квартал через улицу — всё время'],
  ];
  for (const [x, y, p, a, what] of cases) assert.deepStrictEqual([at(x, y, 'peter'), at(x, y, 'all')], [p, a], what);
});

test('the Palace bridge: wooden at Peter\'s time, stone with five arches later; each crosses the Yauza from bank to bank at the same place', () => {
  const w = d.br.find(b => b[0] === 'bdvorcovy'), s = d.br.find(b => b[0] === 'bmy0399gpxasl'), q = d.q || 2;
  assert.deepStrictEqual([w[1], d.era.bdvorcovy, s[1], s[3], d.era.bmy0399gpxasl], ['log', 'peter', 'stone', 5, 'later']);
  const mid = [w, s].map(b => { const [x1, y1, x2, y2] = b[2].map(v => v / q), m = [(x1 + x2) / 2, (y1 + y2) / 2]; assert.deepStrictEqual([kindAt(x1, y1) === 'w', kindAt(...m), kindAt(x2, y2) === 'w'], [false, 'w', false]); return m; });
  assert(Math.hypot(mid[0][0] - mid[1][0], mid[0][1] - mid[1][1]) < 6, 'the two bridges stand at the same place');
});

test('the little bridge on the road between the two ponds of the Zolotoy Rozhok: both ends ashore, the middle over the water', () => {
  const q = d.q || 2, [x1, y1, x2, y2] = d.br.find(b => b[0] === 'brozhok')[2].map(v => v / q);
  assert.deepStrictEqual([kindAt(x1, y1), kindAt((x1 + x2) / 2, (y1 + y2) / 2), kindAt(x2, y2)], [null, 'w', null]);
});

test('known places read as expected', () => {
  const cases = [
    [1080.5, 455.5, 'v', 'дворы в центре слободы'],
    [720.5, 455.5, 'b', 'постройки вдоль улицы у Басманной'],
    [730.5, 410.5, 'g', 'сад у Басманной'],
    [407.5, 877.5, 'c', 'знак церкви'],
    [940.5, 527.5, null, 'улица'],
    [570.5, 578.5, 'g', 'большой сад между Басманными'],
    [1030.5, 905.5, 'l', 'луг у Чечёры, южнее кирхи'],
    [1577, 842, 'p', 'куртина Верхнего сада к югу от главной аллеи'],
    [1700, 800, 'p', 'куртина между звёздами'],
    [1550, 799, null, 'главная аллея'],
    [1641.4, 848.3, 'p', 'газон в середине звезды'],
    [1600, 900, 'p', 'куртина у южной звезды'],
    [1400.5, 470.5, 'g', 'деревья над лугами у Яузы'],
    [1130.5, 1070.5, 'g', 'сад рядами у обсаженной дороги'],
    [782.5, 799.5, 'v', 'выцветшие дворы, не сад'],
    [950.5, 975.5, 'v', 'квартал за Яузой, у переправы'],
    [980.5, 1033.5, null, 'улица между кварталами за Яузой'],
    [1195.5, 915.5, 'v', 'квартал к востоку от пруда'],
    [930.5, 1145.5, 'w', 'Золотой Рожок, нижний пруд'],
    [1060.5, 1130.5, 'w', 'Золотой Рожок, верхний пруд'],
    [1465.5, 490.5, 'k', 'солдатская слобода полка Лефорта, южный ряд'],
    [1530.5, 465.5, 'k', 'солдатская слобода полка Лефорта, северный ряд'],
    [1486.5, 470.5, null, 'главная улица солдатской слободы'],
    [1494.5, 577.5, 'c', 'церковь Петра и Павла у солдатской слободы'],
    [924.5, 345.5, 'c', 'Богоявленская церковь в Елохове'],
    [789.5, 168.5, 'c', 'церковь Покрова в Красном Селе'],
    [1610.5, 110.5, 'v', 'Семёновская слобода, длинный квартал'],
    [1500.5, 165.5, 'v', 'Семёновская слобода, квартал у Яузы'],
    [1390.5, 200.5, 'l', 'остров между рукавами Яузы'],
    [1700.5, 300.5, 'l', 'луга к востоку от Семёновской слободы'],
    [1500.5, 30.5, 'm', 'болото у Яузы'],
  ];
  for (const [x, y, k, what] of cases) assert.strictEqual(kindAt(x, y), k, what);
});

// сады: garden — ряды и деревья точками, клумбы, ограды, вазы и беседки, газоны; куртины — uvs*, аллеи — svs* и sns*
const half = r => { const out = []; for (let i = 0; i < r.length; i += 2) out.push([r[i] / (d.q || 2), r[i + 1] / (d.q || 2)]); return out; };
const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
test('the Upper Garden: 94 groves of the plan, five stars and a round place; its avenues run between the groves, not over them', () => {
  const groves = d.f.filter(f => /^uvs\d+$/.test(f[0])), rounds = d.f.filter(f => /^uvo\d+$/.test(f[0])), ways = d.s.filter(s => /^svs\d+$/.test(s[0]));
  assert.deepStrictEqual([groves.length, rounds.length, d.grove['uvs*'], d.grove['uvo*'], d.era['uvs*'], d.era['svs*']], [94, 6, 'bosk', 'green', 'later', 'later']);
  assert(ways.length > 60 && ways.every(s => s[3] === 'sand' && s[4] >= 3 && s[4] <= 30), 'avenues of sand');
  const bad = new Set();
  ways.forEach(s => { const P = half(s[2]); P.slice(1).forEach((q, i) => { const a = P[i], n = Math.max(1, Math.ceil(Math.hypot(q[0] - a[0], q[1] - a[1]) / 1.5)); for (let k = 0; k <= n; k++) { const x = a[0] + (q[0] - a[0]) * k / n, y = a[1] + (q[1] - a[1]) * k / n; const f = groves.find(f => inRing(f[2], x, y)); if (f) bad.add(s[0] + ' over ' + f[0]); } }); });
  assert.deepStrictEqual([...bad], []);
  const mids = groves.map(f => { const P = half(f[2]); return [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length]; });
  groves.forEach((f, i) => mids.forEach((m, j) => assert(i === j || !inRing(f[2], ...m), f[0] + ' lies over ' + groves[j][0])));
});

test('the gardens by the palaces: rows, beds, fences and single trees are well formed, on the sheet and not in water; streams of the garden end in its pond', () => {
  const g = d.garden, water = d.f.filter(f => f[1] === 'w' && (d.era || {})[f[0]] !== 'peter');
  assert.deepStrictEqual(Object.keys(g).sort(), ['beds', 'fences', 'lawns', 'props', 'rows', 'trees']);
  const on = r => half(r).every(([x, y]) => x > 1150 && x < SHEET && y > 480 && y < 1200), wet = r => half(r).some(([x, y]) => water.some(f => inRing(f[2], x, y)));
  g.rows.forEach(([step, sp, r]) => assert(step >= 4 && step <= 20 && ['lime', 'lime2', 'grove', 'apple'].includes(sp) && r.length >= 4 && on(r) && !wet(r), 'row ' + r));
  g.trees.forEach(([sp, r]) => assert(['lime', 'lime2', 'grove', 'apple'].includes(sp) && r.length > 20 && on(r) && !wet(r), 'trees ' + sp));
  assert(g.beds.length > 30 && g.beds.filter(b => b[1] === b[2] && b[1] < 20).length === 4 && g.beds.every(([r, w, l, c]) => r.length === 4 && on(r) && w > 4 && w < 60 && l > 4 && l < 80 && [0, 1, 2].includes(c)), 'beds');
  assert(g.fences.every(([r]) => r.length >= 4 && on(r)) && g.lawns.length === 2 && g.lawns.every(([r]) => r.length >= 8), 'fences and lawns');
  assert(g.props.every(([t, r]) => ['vase', 'pavilion'].includes(t) && r.length === 4 && on(r)), 'vases and pavilions');
  /* the channel by the octagonal island: as its owner drew it — at Peter's time; later — two parts, between them the pond of the 3D model */
  assert.deepStrictEqual(['rmxt0plib6ah0', 'rmxt0qrh8c6vm'].map(id => d.era[id]), ['peter', 'peter']);
  assert.deepStrictEqual(d.rv.filter(r => /^rnsad\d$/.test(r[0])).length, 2);
});

test('the street of the settlement comes to the Palace bridge that stands at the time', () => {
  const at = id => { const L = half(d.s.find(s => s[0] === id)[2]); return [L[0], L[L.length - 1]]; }, road = at('rd8')[1], line = id => half(d.br.find(b => b[0] === id)[2]);
  [['rd104', 'peter', 'bdvorcovy'], ['rd105', 'later', 'bmy0399gpxasl']].forEach(([id, era, br]) => {
    const [a, b] = at(id), [p, q] = line(br), ext = [p[0] - (q[0] - p[0]) * 0.5, p[1] - (q[1] - p[1]) * 0.5];
    assert.strictEqual(d.era[id], era);
    assert.deepStrictEqual(a, road, id + ' goes on from the street');
    assert(seg(b, ext, p) < 1, id + ' ends on the axis of the bridge: ' + seg(b, ext, p).toFixed(2));
  });
});

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
