"""Builds layer1739.json — areas of the 1739 plan by colour: постройки, церкви, поселения, сады/рощи, регулярные сады, луга, реки/пруды.

Usage: python3 tools/build_layer.py plan1739-basmanny.jpg layer1739.json   (needs numpy and opencv-python)
Format v2: f = [id, kind, ring, hole…] with ids a0, a1… (hand-made u… areas, streets s and notes {id: text} from an existing file are kept); s = streets [id, name, points]; proj = ids of areas the plan draws as a project, not as surveyed (PROJECT_ZONES); notes = {id: text} (AREA_NOTES); houses = {id: {t, fl, rf, src}} for hand-drawn houses (kind h); vp = viewpoints [id, name, [u, v], azimuth]. Coordinates are plan-image pixels ×q (q = 2), so the page projects them through the same correction as the plan.
Colour key follows the plan's hand colouring as read for this project; water corridors and church symbols were checked by eye.
"""
import sys
import cv2, numpy as np, json
plan = cv2.imread(sys.argv[1])
H, W = plan.shape[:2]
U0, U1, V0, V1 = 380, 1520, 230, 1360                       # area covered by the layer (plan px)
lab0 = cv2.cvtColor(plan, cv2.COLOR_BGR2LAB).astype(np.float32); lab0[..., 1:] -= 128
ink = (((lab0[..., 0] < 115) & (np.hypot(lab0[..., 1], lab0[..., 2]) < 22)) | (lab0[..., 0] < 70)).astype(np.uint8)
paint = cv2.medianBlur(cv2.inpaint(plan, cv2.dilate(ink, np.ones((2, 2), np.uint8)), 3, cv2.INPAINT_TELEA), 5)
lab = cv2.cvtColor(paint, cv2.COLOR_BGR2LAB).astype(np.float32); lab[..., 1:] -= 128
L, A, B = lab[..., 0], lab[..., 1], lab[..., 2]
reg = cv2.GaussianBlur(lab, (0, 0), 5); Lr, Ar, Br = reg[..., 0], reg[..., 1], reg[..., 2]
dots = cv2.blur(ink.astype(np.float32), (13, 13)); dens = cv2.blur(ink.astype(np.float32), (11, 11))
NONE, BUILD, CHURCH, YARD, GREEN, WATER = 0, 1, 2, 3, 4, 5   # YARD: yellow paint with dots — поселения, жилые дворы
lbl = np.zeros((H, W), np.uint8)
green = Ar < -5.5
lbl[green] = GREEN
lbl[~green & ((Br > 21) | ((Br > 17.5) & (dots > 0.05)))] = YARD
def mode_filter(lb, classes, k):
    votes = np.stack([cv2.blur((lb == c).astype(np.float32), (k, k)) for c in classes])
    return np.array(classes, np.uint8)[votes.argmax(0)]
lbl = mode_filter(lbl, [NONE, YARD, GREEN], 9)
white = (L > 186) & (np.hypot(A, B) < 17) & (B < 21)
lbl[cv2.morphologyEx(white.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0] = NONE
# water: colour/texture detection, kept only inside corridors traced along the waterways
wdet = (B < 15.5) & (A < 1) & (L > 110) & (L < 205) & (dens > 0.12)
wdet = cv2.morphologyEx(wdet.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
lines = {
  'yauza': [(1357, 250), (1345, 280), (1335, 310), (1327, 340), (1320, 365), (1312, 395), (1302, 422), (1290, 438), (1275, 446),
            (1260, 452), (1248, 462), (1240, 475), (1235, 490), (1232, 500), (1226, 525), (1219, 550), (1211, 578), (1203, 600),
            (1200, 630), (1199, 660), (1200, 690), (1201, 720), (1205, 745), (1203, 770), (1212, 800), (1210, 835), (1195, 860),
            (1175, 870), (1150, 876), (1120, 878), (1100, 876)],
  'loop':  [(1100, 876), (1088, 840), (1065, 818), (1040, 815), (1000, 816), (960, 818), (930, 822), (900, 830), (860, 825),
            (820, 815), (795, 820), (778, 850), (770, 900), (768, 950), (775, 990)],
  'south': [(887, 960), (887, 977), (900, 1030), (887, 1097), (847, 1150), (793, 1203), (780, 1243), (775, 1300), (770, 1360)],
  'west':  [(380, 1163), (513, 1163), (647, 1170), (740, 1190), (780, 1223)],
}
corr = np.zeros((H, W), np.uint8)
for pts in lines.values(): cv2.polylines(corr, [np.array(pts, np.int32)], False, 1, 50)
cv2.rectangle(corr, (1195, 572), (1262, 700), 1, -1)        # loop of the Yauza east of the palace
cv2.rectangle(corr, (765, 795), (1110, 965), 1, -1)         # river branches and pond south of the Sloboda
water = (wdet > 0) & (corr > 0)
yz = np.zeros((H, W), np.uint8)                              # hand-traced centre line where detection has gaps
cv2.polylines(yz, [np.array(lines['yauza'], np.int32)], False, 1, 9)
water |= yz > 0
water = cv2.morphologyEx(water.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
n, lb, st, _ = cv2.connectedComponentsWithStats(water.astype(np.uint8), 8)
water = np.isin(lb, [k for k in range(1, n) if st[k, 4] >= 150])
lbl[water] = WATER
red = ((A > 7.5) & (L < 190)).astype(np.uint8)
red = cv2.morphologyEx(red, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
n, lb, st, _ = cv2.connectedComponentsWithStats(red, 8)
lbl[np.isin(lb, [k for k in range(1, n) if st[k, 4] >= 8])] = BUILD
for (u, v) in [(383, 820), (407, 877), (519, 915), (811, 1282)]:   # church symbols confirmed by eye
    k = lb[v, u] or lb[v - 3:v + 4, u - 3:u + 4].max()
    if k: lbl[cv2.dilate((lb == k).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0] = CHURCH
out = np.zeros_like(lbl); out[V0:V1, U0:U1] = lbl[V0:V1, U0:U1]
# cut поселения (yards) and green areas along drawn lines (block and plot boundaries), so each block is its own shape.
# A line pixel is clearly darker than its surroundings; isolated dots (stippling, tree marks) are dropped by size.
gray = cv2.cvtColor(plan, cv2.COLOR_BGR2GRAY).astype(np.float32)
dark = (gray < cv2.GaussianBlur(gray, (0, 0), 4) - 22).astype(np.uint8)
n3, lb3, st3, _ = cv2.connectedComponentsWithStats(dark, 8)
elong = [k for k in range(1, n3) if st3[k, 4] >= 25 and max(st3[k, 2], st3[k, 3]) >= 12]
lines_m = cv2.dilate(np.isin(lb3, elong).astype(np.uint8), np.ones((2, 2), np.uint8)) > 0
cut = lines_m & np.isin(out, [YARD, GREEN])
out[cut] = NONE
print('cut px', int(cut.sum()))

# Green paint is three different things, told apart by eye (the colour is the same):
#   g — сад или роща: tree marks, often in rows, usually behind an estate;
#   l — луг: pale wash in streaks with short grass strokes (the default);
#   p — регулярный сад: dark bosquets cut by straight alleys (Головинский сад).
# A green area takes the kind of the seed point inside it. CUTS re-mark part of one mixed area (the one holding
# the first point) along a drawn edge; the cut-off parts get new ids after all others, so existing ids stay put.
# The 'v' seeds are faded поселения (yellow) that read as green.
GREEN_SEEDS = [('g', 570, 578), ('g', 724, 407), ('g', 1325, 631), ('g', 1252, 767), ('g', 1097, 1171), ('g', 1267, 275),
               ('g', 996, 247), ('g', 1087, 803), ('p', 1457, 883),
               ('v', 782, 799), ('v', 497, 773), ('v', 669, 723), ('v', 464, 808)]
GREEN_CUTS = [((1400, 600), 'g', [(1338, 400), (1470, 400), (1470, 525), (1365, 525), (1338, 455)]),   # trees above the meadows by the Yauza
              ((1400, 600), 'p', [(1468, 580), (1530, 580), (1530, 740), (1468, 740)]),               # north corner of the Головинский сад
              ((1464, 988), 'g', [(1080, 1000), (1175, 1000), (1200, 1030), (1215, 1060), (1190, 1092),
                                  (1165, 1140), (1080, 1145)])]                                       # orchard west of the tree-lined road
MIN_PART = 150                                                     # smaller cut-off bits stay with their neighbours

def green_parts(reg, x0, y0):
    """Splits one green area (reg: its pixels in a box at x0, y0) by kind; returns [(kind, mask)], biggest first."""
    h, w = reg.shape
    inside = lambda u, v: 0 <= u - x0 < w and 0 <= v - y0 < h and reg[v - y0, u - x0]
    kind = np.full(reg.shape, next((k for k, u, v in GREEN_SEEDS if inside(u, v)), 'l'), '<U1')
    for (u, v), k, poly in GREEN_CUTS:
        if not inside(u, v): continue
        pm = np.zeros(reg.shape, np.uint8)
        cv2.fillPoly(pm, [np.array(poly, np.int32) - np.array([x0, y0], np.int32)], 1)
        kind[pm > 0] = k
    kind[~reg] = ''
    for k in sorted(set(kind[reg])):                               # give small bits to the kind around them
        n, lb, st, _ = cv2.connectedComponentsWithStats((kind == k).astype(np.uint8), 8)
        for j in range(1, n):
            if st[j, 4] >= MIN_PART: continue
            bit = lb == j
            ring = (cv2.dilate(bit.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & ~bit & reg & (kind != k)
            if ring.any():
                ks, cnt = np.unique(kind[ring], return_counts=True); kind[bit] = ks[cnt.argmax()]
    parts = [(str(k), kind == k) for k in sorted(set(kind[reg]))]
    return sorted(parts, key=lambda p: -p[1].sum())

def shapes(mask, amin, eps, x0=0, y0=0):
    """Outer contours of a mask with their holes, as rings in half-pixels."""
    global nverts
    cs, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    res = []
    if hier is None: return res, cs, None
    hier = hier[0]
    for i, cnt in enumerate(cs):
        if hier[i][3] != -1 or cv2.contourArea(cnt) < amin: continue
        rings = []
        for j in [i] + [k for k in range(len(cs)) if hier[k][3] == i]:
            if j != i and cv2.contourArea(cs[j]) < 30: continue
            ap = cv2.approxPolyDP(cs[j], eps, True).reshape(-1, 2).astype(np.float32) + 0.5 + np.array([x0, y0], np.float32)
            if len(ap) < 3: continue
            rings.append([int(round(x * 2)) for p in ap for x in p]); nverts += len(ap)
        if rings: res.append((i, rings))
    return res, cs, hier

def area_of(rings):
    """Area in plan px² of an outer ring minus its holes (rings in half-pixels)."""
    def one(r):
        x, y = np.array(r[0::2], float), np.array(r[1::2], float)
        return abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 8
    return one(rings[0]) - sum(one(r) for r in rings[1:])

# vectorise per class, in plan pixel coordinates (stored as half-pixels)
spec = {BUILD: ('b', 10, 0.7), CHURCH: ('c', 20, 0.7), YARD: ('v', 40, 1.2), GREEN: ('g', 60, 1.5), WATER: ('w', 60, 1.0)}
feats, extra, nverts = [], [], 0
for c, (code, amin, eps) in spec.items():
    mask = (out == c).astype(np.uint8)
    if c in (YARD, GREEN, WATER): mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    found, cs, hier = shapes(mask, amin, eps)
    if c == GREEN: _, cc = cv2.connectedComponents(mask, connectivity=8)
    for i, rings in found:
        if c != GREEN: feats.append([code] + rings); continue
        x, y, w, h = cv2.boundingRect(cs[i]); x0, y0 = x - 1, y - 1
        u, v = cs[i][0][0]
        reg = np.pad(cc[y:y + h, x:x + w] == cc[v, u], 1)
        parts = green_parts(reg, x0, y0)
        if len(parts) == 1: feats.append([parts[0][0]] + rings); continue
        pieces = sorted(((area_of(r), k, r) for k, pm in parts for _, r in shapes(pm.astype(np.uint8), amin, eps, x0, y0)[0]),
                        key=lambda t: -t[0])
        feats.append([pieces[0][1]] + pieces[0][2])                # the biggest piece keeps the area's place and id
        extra += [[k] + r for _, k, r in pieces[1:]]
feats += extra

# Drawn as a project, not as surveyed. П. В. Сытин («История планировки и застройки Москвы», т. 1, 1950) reads these
# parts of the plan as a new layout: rows of identical joined houses with long yard-gardens behind them, from Басманный
# переулок to Разгуляй on both sides of Новая Басманная and on the left side of Старая Басманная (zone 1), and the same
# rows without yards along Спартаковская, Елоховская (Бауманская) площадь, Бакунинская and Нижняя Красносельская
# (zone 2). Areas of the listed kinds mostly inside a zone are marked 'proj'; one half in, half out is cut along the
# zone edge (the cut-off part gets a new id after all others).
PROJECT_ZONES = [('bg', [(428, 466), (575, 466), (575, 400), (636, 378), (838, 378), (868, 404), (868, 470), (835, 545),
                         (800, 520), (780, 528), (747, 564), (703, 597), (650, 640), (605, 646), (598, 640), (575, 632),
                         (530, 583), (497, 520), (428, 520)]),
                 ('b', [(790, 226), (1155, 226), (1155, 276), (1110, 284), (1060, 302), (1020, 330), (995, 350),
                        (973, 350), (973, 382), (930, 432), (860, 435), (850, 392), (790, 392)])]
# Notes shown with an area, found by a point inside it.
AREA_NOTES = [((1024, 759), 'Сытин (1950) пишет, что квартал между Чечорой и улицей Радио нарисован занятым садами. '
                            'По рисунку — штрихи травы, как на лугах, — здесь луг.')]
KIND_SPEC = {'b': (10, 0.7), 'c': (20, 0.7), 'v': (40, 1.2), 'g': (60, 1.5), 'l': (60, 1.5), 'p': (60, 1.5), 'w': (60, 1.0)}

def fill(rings, x0, y0, h, w):
    """Mask of an area (rings in half-pixels) in a box at x0, y0."""
    m = np.zeros((h, w), np.uint8)
    for j, r in enumerate(rings):
        pts = (np.array(r, np.float32).reshape(-1, 2) / 2 - 0.5 - np.array([x0, y0], np.float32)).round().astype(np.int32)
        cv2.fillPoly(m, [pts], 0 if j else 1)
    return m

zone = {}
for kinds, poly in PROJECT_ZONES:
    zm = np.zeros((H, W), np.uint8); cv2.fillPoly(zm, [np.array(poly, np.int32)], 1)
    for k in kinds: zone[k] = zone.get(k, np.zeros((H, W), np.uint8)) | zm
proj, extra = set(), []
for n, f in enumerate(feats):
    if f[0] not in zone: continue
    xs = [x / 2 for r in f[1:] for x in r[0::2]]; ys = [y / 2 for r in f[1:] for y in r[1::2]]
    x0, y0 = int(min(xs)) - 2, int(min(ys)) - 2; w, h = int(max(xs)) + 3 - x0, int(max(ys)) + 3 - y0
    m = fill(f[1:], x0, y0, h, w); z = zone[f[0]][y0:y0 + h, x0:x0 + w]
    share = (m & z).sum() / max(1, m.sum())
    if share >= 0.9: proj.add(n); continue
    if share <= 0.1: continue
    amin, eps = KIND_SPEC[f[0]]
    inside = m & z
    for side in (1, 0):                                            # bits smaller than MIN_PART go to the other side
        part = (inside == side) & (m > 0)
        n_, lb, st, _ = cv2.connectedComponentsWithStats(part.astype(np.uint8), 8)
        for j in range(1, n_):
            if st[j, 4] < MIN_PART: inside[lb == j] = 1 - side
    pieces = sorted(((area_of(r), p, r) for p, pm in ((True, inside & m), (False, m & (1 - inside)))
                     for _, r in shapes(pm.astype(np.uint8), amin, eps, x0, y0)[0]), key=lambda t: -t[0])
    feats[n] = [f[0]] + pieces[0][2]                               # the biggest piece keeps the area's place and id
    if pieces[0][1]: proj.add(n)
    for _, p, r in pieces[1:]:
        if p: proj.add(len(feats) + len(extra))
        extra.append([f[0]] + r)
feats += extra

import os, gzip
old = json.load(open(sys.argv[2], encoding='utf-8')) if os.path.exists(sys.argv[2]) else {}
keep = [f for f in old.get('f', []) if not str(f[0]).startswith('a')]   # hand-made areas (u…), streets and notes survive a rebuild
out = {'v': 2, 'img': 'plan1739-basmanny.jpg', 'box': [U0, V0, U1, V1], 'q': 2,
       'f': [['a%d' % i] + f for i, f in enumerate(feats)] + keep, 's': old.get('s', [])}
byhand = [i for i in old.get('proj', []) if any(str(f[0]) == i for f in keep)]                  # redrawn by hand, still drawn by project
if proj or byhand: out['proj'] = ['a%d' % n for n in sorted(proj)] + byhand
notes = {}
for (u, v), text in AREA_NOTES:
    for i, f in enumerate(feats):
        rs = [np.array(r, np.float32).reshape(-1, 2) / 2 for r in f[1:]]
        if cv2.pointPolygonTest(rs[0], (u, v), False) > 0 and not any(cv2.pointPolygonTest(r, (u, v), False) > 0 for r in rs[1:]):
            notes['a%d' % i] = text
others = {str(x[0]) for key in ('s', 'br', 'rv') for x in old.get(key, [])}      # streets, bridges and stream parts are hand-made: their notes stay
notes.update({k: v for k, v in old.get('notes', {}).items() if k in others or any(str(f[0]) == k for f in keep)})
if notes: out['notes'] = notes
houses = {k: v for k, v in old.get('houses', {}).items() if any(str(f[0]) == k for f in keep)}   # hand-drawn houses keep their kind
if houses: out['houses'] = houses
if old.get('vp'): out['vp'] = old['vp']                                                        # viewpoints are hand-made too
for k in ('br', 'rv', 'types', 'gone'):                                                          # so are bridges, streams and house types
    if old.get(k): out[k] = old[k]
hand = lambda i: not str(i).startswith('a')                                                      # automatic areas get new numbers: their choices go
if [i for i in old.get('own', []) if hand(i)]: out['own'] = [i for i in old['own'] if hand(i)]
for k in ('mix', 'crop', 'trade', 'faith', 'grove', 'fish', 'era'):
    kept = {i: v for i, v in old.get(k, {}).items() if hand(i)}
    if kept: out[k] = kept
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
raw = open(sys.argv[2], 'rb').read()
print('features', len(feats), 'vertices', nverts, 'size', len(raw), 'gzip', len(gzip.compress(raw)))
from collections import Counter; print(Counter(f[0] for f in feats))
