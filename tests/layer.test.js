// Checks layer1739.json («Что было»): structure, bounds, and the kind at a few known places of the plan.
// Usage: node tests/layer.test.js layer1739.json
const fs = require('fs');
const assert = require('assert');

const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const KINDS = new Set(['b', 'c', 'o', 'g', 'w']);
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log('ok   ', name); }
  catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); }
};

// same rule as the page: even-odd over all rings, coordinates stored as half-pixels
function inRing(r, x, y) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i] / 2, yi = r[i + 1] / 2, xj = r[j] / 2, yj = r[j + 1] / 2;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const kindAt = (x, y) => {
  const f = d.f.find(f => f.slice(1).reduce((n, r) => n + inRing(r, x, y), 0) % 2 === 1);
  return f ? f[0] : null;
};

test('structure: known kinds, closed rings with at least three points, inside the marked box', () => {
  const [x0, y0, x1, y1] = d.box;
  assert(d.f.length > 100, 'too few areas');
  for (const f of d.f) {
    assert(KINDS.has(f[0]), 'unknown kind ' + f[0]);
    for (const r of f.slice(1)) {
      assert(r.length >= 6 && r.length % 2 === 0, 'bad ring');
      for (let i = 0; i < r.length; i += 2) {
        assert(r[i] / 2 >= x0 - 1 && r[i] / 2 <= x1 + 1 && r[i + 1] / 2 >= y0 - 1 && r[i + 1] / 2 <= y1 + 1, 'point outside the box');
      }
    }
  }
  const count = k => d.f.filter(f => f[0] === k).length;
  console.log(`      ${d.f.length} areas: огороды ${count('o')}, сады/луга ${count('g')}, постройки ${count('b')}, вода ${count('w')}, церкви ${count('c')}`);
});

test('known places read as expected', () => {
  const cases = [
    [1080.5, 455.5, 'o', 'огород в центре слободы'],
    [720.5, 455.5, 'b', 'постройки вдоль улицы у Басманной'],
    [730.5, 410.5, 'g', 'сад у Басманной'],
    [1302.5, 422.5, 'w', 'Яуза выше Лефортовского дворца'],
    [407.5, 877.5, 'c', 'знак церкви'],
    [940.5, 527.5, null, 'улица'],
  ];
  for (const [x, y, k, what] of cases) assert.strictEqual(kindAt(x, y), k, what);
});

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
