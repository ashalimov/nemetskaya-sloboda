// The start of 3D: nothing beside the scene may stop it, and nothing may leave «Строю макет…» on the screen for ever.
// Usage: node tests/zapusk.test.js [index.html] (from the site root). The code is taken from index.html as it is.
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'index.html'), 'utf8');
let failures = 0;
const test = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { failures++; console.log('FAIL ', name, '\n     ', e.message); } };
const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + 1); assert(i >= 0 && j > i, a); return html.slice(i, j); };
const MODELS = new Function(section('const MODELS =', 'const maybeOff =') + 'return MODELS;')();

test('a building without an outline is asked for one nowhere: the big map and the mini-map leave it out', () => {
  // 29 December 2026: the estate without marks has no outline; the mini-map in the «1739» mode asked for it, and 3D opened no more
  const uses = [...html.matchAll(/builtNow\(\)\.filter\((M => (?:[^()]|\([^()]*\))*)\)\.(?:flatMap|forEach)\(M => (?:(?!builtNow)[\s\S]){0,260}?modelFootLL\(M\)/g)];
  assert.strictEqual(uses.length, 2, 'the big map and the mini-map: ' + uses.length);
  const bare = MODELS.filter(M => !M.novel && !M.line && !M.foot);
  assert(bare.length, 'there are such buildings');
  uses.forEach((u, i) => { const takes = new Function('return ' + u[1])(); assert.deepStrictEqual(bare.filter(takes).map(M => M.id), [], ['the big map', 'the mini-map'][i]); });
});

test('a slip in the markup of the mini-map leaves the map of today, and is not repeated with every frame', () => {
  const merged = {}, said = [], button = {setAttribute() {}}, tiles = {setOpacity() {}};
  const mini = {map: {hasLayer: () => false}, tiles, mark: null, markFor: null};
  let tries = 0;
  const mode = new Function('mini', '$', 'merged', 'miniMarkup', 'console', section('function miniMode(m) {', 'function miniApply()') + 'return miniMode;')(mini, () => button, merged, () => { tries++; throw new Error('slip'); }, {error: (...a) => said.push(a)});
  mode('1739');
  assert.deepStrictEqual([mini.mode, mini.markFor === merged, tries, said.length], ['1739', true, 1, 1]);
  mode('now');
  assert.deepStrictEqual([mini.mode, tries], ['now', 1]);
});

test('a scene that did not come out closes 3D and says why; one that did says nothing', () => {
  const log = [], esc = new Function(section('const esc = ', '\n') + 'return esc;')();
  const start = scene3D => new Function('scene3D', 'close3D', 'toast', 'esc', 'console', section('function start3D(T, view, opts) {', 'function scene3D(') + 'return start3D;')(scene3D, () => log.push('closed'), t => log.push(t), esc, {error() {}});
  start(() => {})({}, {}, {});
  assert.deepStrictEqual(log, []);
  start(() => { throw new Error('a < b'); })({}, {}, {});
  assert(log[0] === 'closed' && log.length === 2 && log[1].includes('a &lt; b') && !log[1].includes('a < b'), log.join(' | '));
});

test('every start and every rebuilding goes through that guard; the mini-map is asked with care', () => {
  assert.strictEqual(html.split('scene3D(').length - 1, 2, 'scene3D is defined once and called once');
  const scene = section('function scene3D(T, view, opts) {', 'function arRebuild()'), calls = scene.match(/.*\bminiOpen\(\).*/g);
  assert(calls.length === 1 && /try \{ miniOpen\(\); \} catch/.test(calls[0]), calls.join());
});

test('the label tells loading from building', () => {
  const open = section('function open3D(view, opts) {', 'function start3D(');
  const at = s => { const i = open.indexOf(s); assert(i > 0, s); return i; };
  assert(at('Загружаю 3D-движок…') < at('Promise.all([threeLoad') && at('Promise.all([threeLoad') < at('Строю макет…'));
});

if (failures) { console.log('\nfailed: ' + failures); process.exit(1); }
console.log('\nall passed');
