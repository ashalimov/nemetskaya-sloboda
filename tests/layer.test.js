// Checks layer1739.json («Что было»): structure, bounds, and the kind at a few known places of the plan.
// Usage: node tests/layer.test.js layer1739.json
const fs = require('fs');
const assert = require('assert');

const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const KINDS = new Set(['b', 'c', 'v', 'o', 'g', 'p', 'l', 'h', 'w', 'm', 't', 'd', 'k']);  // v поселение, g сад, p регулярный сад, l луг; o огород, m болото, t рынок и d причал — только ручная разметка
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
        assert(r[i] / q >= 0 && r[i] / q <= 1775 && r[i + 1] / q >= 0 && r[i + 1] / q <= 1410, 'point outside the plan');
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
    assert(d.f.some(f => String(f[0]) === id) || (d.rv || []).some(r => r[0] === id) || (d.br || []).some(b => b[0] === id) || (d.s || []).some(s => s[0] === id),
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
    assert(r[2].every((x, i) => x >= 0 && x <= (i % 2 ? 1410 : 1775) * q), 'stream outside the plan: ' + r[0]);
    assert(W.includes(r[3]), 'bad width at ' + r[0]);
    assert(r.length <= 4 || r[4] === 1, 'bad approximate flag at ' + r[0]);
  }
});

test('the rivers of the cards have their lines: Чечёра, Кукуй, Черногрязка', () => {
  const rv = d.rv || [];
  ['chechera', 'kukuy', 'chernogryazka'].forEach(pl => assert(rv.some(r => r[1] === pl), 'no line for ' + pl));
});

// era: 'peter' — only at Peter's time, 'later' — appeared after him; no mark — all the time
const seen = (id, era) => { const v = (d.era || {})[id]; return !v || v === (era === 'all' ? 'later' : 'peter'); };
test('the two times: marks are known and point to existing things; the Slobodskoy Palace has its garden, and the quarters under it are of Peter\'s time only', () => {
  const ids = new Set([...d.f, ...(d.s || []), ...(d.br || []), ...(d.rv || [])].map(x => String(x[0])));
  for (const [id, v] of Object.entries(d.era || {})) assert(ids.has(id) && ['peter', 'later'].includes(v), 'bad time mark ' + id + ': ' + v);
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
    [1457.5, 883.5, 'p', 'Головинский сад'],
    [1500.5, 650.5, 'p', 'северный угол Головинского сада'],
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

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
