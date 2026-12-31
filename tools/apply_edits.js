// Bakes edits sent from «Править разметку» into layer1739.json, so everyone sees them.
// Usage: node tools/apply_edits.js layer1739.json edits.json   (edits.json may be the pasted text; the file is rewritten)
const fs = require('fs');

function applyEdits(d, e) {
  const q = d.q || 2;
  const del = new Set(e.del || []);
  // gone — номера, что при внесении слились с другими или убраны: присланные снова, они не возвращаются
  const gone = new Set(d.gone || []), keep = list => (list || []).filter(x => !gone.has(x.id));
  e = Object.assign({}, e, {add: keep(e.add), st: keep(e.st), vp: keep(e.vp), br: keep(e.br), rv: keep(e.rv)});
  d.f = d.f.filter(f => !del.has(f[0]) && !(e.hideAuto && String(f[0])[0] === 'a'));
  d.rv = (d.rv || []).filter(r => !del.has(r[0]));                 // речки и ручьи: [id, река ('' — ручей), точки, ширина в 3D, 1 — примерный]
  for (const r of e.rv || []) {
    if (!d.rv.some(x => x[0] === r.id)) d.rv.push([r.id, r.pl || '', r.p.map(x => Math.round(x * q)), r.w, ...(r.dash ? [1] : [])]);
  }
  if (!d.rv.length) delete d.rv;
  if (d.proj) d.proj = d.proj.filter(id => d.f.some(f => f[0] === id));
  if (d.houses) for (const id of Object.keys(d.houses)) if (!d.f.some(f => f[0] === id)) delete d.houses[id];
  for (const a of e.add || []) {
    if (d.f.some(f => f[0] === a.id)) continue;
    d.f.push([a.id, a.k, ...a.rs.map(r => r.map(x => Math.round(x * q)))]);
    if (a.k === 'h') (d.houses = d.houses || {})[a.id] = a.h;      // дом: тип, этажи, крыша, источник, свой вид (d)
  }
  d.vp = (d.vp || []).filter(v => !del.has(v[0]));                 // точки обзора: [id, название, [u, v], азимут, наклон взгляда]
  for (const v of e.vp || []) {
    if (d.vp.some(x => x[0] === v.id)) continue;
    const row = [v.id, v.n || '', v.p.map(x => Math.round(x * q)), v.az];
    if (v.pt) row.push(v.pt);                                       // наклон пишется, только если смотрят вверх или вниз
    d.vp.push(row);
  }
  if (!d.vp.length) delete d.vp;
  d.s = (d.s || []).filter(s => !del.has(s[0]));                   // улицы: [id, название, точки (до десятых), дорога, ширина проезда в метрах — если задана]; простая земля не пишется
  for (const s of e.st || []) {
    if (!d.s.some(x => x[0] === s.id)) d.s.push([s.id, s.n || '', s.p.map(x => Math.round(x * q * 10) / 10), ...(s.w ? [s.r || 'earth', s.w] : s.r && s.r !== 'earth' ? [s.r] : [])]);
  }
  d.br = (d.br || []).filter(b => !del.has(b[0]));                 // мосты: [id, вид, [x1, y1, x2, y2, …], арок — у каменного, если задано]; у настила точек бывает больше двух
  for (const b of e.br || []) {
    if (!d.br.some(x => x[0] === b.id)) d.br.push([b.id, b.t, b.p.map(x => Math.round(x * q)), ...(b.t === 'stone' && b.n ? [b.n] : [])]);
  }
  if (!d.br.length) delete d.br;
  // пояснения — у участков, участков русла, мостов и улиц: у убранных они уходят вместе с ними
  // номер со звёздочкой — сразу о всех с таким началом: «uvs*» — uvs1, uvs2 … (куртины и аллеи садов)
  const same = (x, id) => x === id || (String(id).endsWith('*') && String(x).replace(/\d+$/, '*') === id);
  const has = id => d.f.some(f => same(f[0], id)) || [d.rv, d.br, d.s].some(list => (list || []).some(x => same(x[0], id)));
  if (d.notes) for (const id of Object.keys(d.notes)) if (!has(id)) delete d.notes[id];
  // дворы только с нарисованными домами, рощи и садки — тоже уходят вместе со своими участками
  if (d.own) { d.own = d.own.filter(id => d.f.some(f => f[0] === id && f[1] === 'v')); if (!d.own.length) delete d.own; }
  if (d.off) { d.off = d.off.filter(id => d.f.some(f => f[0] === id)); if (!d.off.length) delete d.off; }      // проведённое не по плану
  for (const key of ['grove', 'fish']) if (d[key]) {
    for (const id of Object.keys(d[key])) if (!d.f.some(f => same(f[0], id))) delete d[key][id];
    if (!Object.keys(d[key]).length) delete d[key];
  }
  for (const [id, t] of Object.entries(e.types || {})) {          // типы домов из конструктора; null — убрать
    if (t === null) { if (d.types) delete d.types[id]; } else (d.types = d.types || {})[id] = t;
  }
  if (d.types && !Object.keys(d.types).length) delete d.types;
  for (const [id, m] of Object.entries(e.mix || {})) {             // какие дома ставить условно на участке; пусто — как обычно
    if (Array.isArray(m) && m.length) (d.mix = d.mix || {})[id] = m; else if (d.mix) delete d.mix[id];
  }
  if (d.mix) for (const id of Object.keys(d.mix)) if (!d.f.some(f => f[0] === id)) delete d.mix[id];
  if (d.mix && !Object.keys(d.mix).length) delete d.mix;
  for (const [id, c] of Object.entries(e.crop || {})) {            // что растёт на огороде; пусто — как обычно
    if (c) (d.crop = d.crop || {})[id] = c; else if (d.crop) delete d.crop[id];
  }
  if (d.crop) for (const id of Object.keys(d.crop)) if (!d.f.some(f => f[0] === id)) delete d.crop[id];
  if (d.crop && !Object.keys(d.crop).length) delete d.crop;
  for (const [id, t] of Object.entries(e.trade || {})) {          // ремесло квартала; пусто — разные
    if (t) (d.trade = d.trade || {})[id] = t; else if (d.trade) delete d.trade[id];
  }
  if (d.trade) for (const id of Object.keys(d.trade)) if (!d.f.some(f => f[0] === id)) delete d.trade[id];
  if (d.trade && !Object.keys(d.trade).length) delete d.trade;
  for (const [id, f] of Object.entries(e.faith || {})) {          // какой веры церковь; пусто — православная
    if (f) (d.faith = d.faith || {})[id] = f; else if (d.faith) delete d.faith[id];
  }
  if (d.faith) for (const id of Object.keys(d.faith)) if (!d.f.some(f => f[0] === id && f[1] === 'c')) delete d.faith[id];
  if (d.faith && !Object.keys(d.faith).length) delete d.faith;
  for (const [id, t] of Object.entries(e.era || {})) {            // когда было: 'peter' — только при Петре, 'later' — после него; пусто — всё время
    if (t) (d.era = d.era || {})[id] = t; else if (d.era) delete d.era[id];
  }
  if (d.era) for (const id of Object.keys(d.era)) if (!has(id)) delete d.era[id];
  if (d.era && !Object.keys(d.era).length) delete d.era;
  if (d.drawn) d.drawn = d.drawn.filter(has);                      // сады остаются (garden, drawn): их в редакторе не рисуют
  return d;
}

if (require.main === module) {
  const [layerPath, editsPath] = process.argv.slice(2);
  const d = JSON.parse(fs.readFileSync(layerPath, 'utf8'));
  const t = fs.readFileSync(editsPath, 'utf8');
  const e = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  if (!e.layer1739edits) throw new Error('not an edits file');
  const before = [d.f.length, (d.s || []).length, (d.vp || []).length, Object.keys(d.types || {}).length, Object.keys(d.mix || {}).length,
    (d.br || []).length, Object.keys(d.crop || {}).length, Object.keys(d.trade || {}).length, Object.keys(d.faith || {}).length, (d.rv || []).length, Object.keys(d.era || {}).length];
  fs.writeFileSync(layerPath, JSON.stringify(applyEdits(d, e)));
  console.log(`areas ${before[0]} → ${d.f.length}, streets ${before[1]} → ${d.s.length}, views ${before[2]} → ${(d.vp || []).length}, ` +
    `house types ${before[3]} → ${Object.keys(d.types || {}).length}, areas with chosen houses ${before[4]} → ${Object.keys(d.mix || {}).length}, ` +
    `bridges ${before[5]} → ${(d.br || []).length}, gardens with crops ${before[6]} → ${Object.keys(d.crop || {}).length}, ` +
    `quarters with a trade ${before[7]} → ${Object.keys(d.trade || {}).length}, churches of a chosen faith ${before[8]} → ${Object.keys(d.faith || {}).length}, ` +
    `streams ${before[9]} → ${(d.rv || []).length}, items of one time only ${before[10]} → ${Object.keys(d.era || {}).length}`);
}
module.exports = {applyEdits};
