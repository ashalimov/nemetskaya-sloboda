"""Builds layer1739.json — areas of the 1739 plan by colour: постройки, церкви, огороды, сады/рощи/луга, реки/пруды.

Usage: python3 tools/build_layer.py plan1739-basmanny.jpg layer1739.json   (needs numpy and opencv-python)
Format v2: f = [id, kind, ring, hole…] with ids a0, a1… (hand-made u… areas, streets s and notes {id: text} from an existing file are kept); s = streets [id, name, points]. Coordinates are plan-image pixels ×q (q = 2), so the page projects them through the same correction as the plan.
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
NONE, BUILD, CHURCH, OGOROD, GREEN, WATER = 0, 1, 2, 3, 4, 5
lbl = np.zeros((H, W), np.uint8)
green = Ar < -5.5
lbl[green] = GREEN
lbl[~green & ((Br > 21) | ((Br > 17.5) & (dots > 0.05)))] = OGOROD
def mode_filter(lb, classes, k):
    votes = np.stack([cv2.blur((lb == c).astype(np.float32), (k, k)) for c in classes])
    return np.array(classes, np.uint8)[votes.argmax(0)]
lbl = mode_filter(lbl, [NONE, OGOROD, GREEN], 9)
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
# cut огороды and green areas along drawn lines (block and plot boundaries), so each block is its own shape.
# A line pixel is clearly darker than its surroundings; isolated dots (stippling, tree marks) are dropped by size.
gray = cv2.cvtColor(plan, cv2.COLOR_BGR2GRAY).astype(np.float32)
dark = (gray < cv2.GaussianBlur(gray, (0, 0), 4) - 22).astype(np.uint8)
n3, lb3, st3, _ = cv2.connectedComponentsWithStats(dark, 8)
elong = [k for k in range(1, n3) if st3[k, 4] >= 25 and max(st3[k, 2], st3[k, 3]) >= 12]
lines_m = cv2.dilate(np.isin(lb3, elong).astype(np.uint8), np.ones((2, 2), np.uint8)) > 0
cut = lines_m & np.isin(out, [OGOROD, GREEN])
out[cut] = NONE
print('cut px', int(cut.sum()))

# vectorise per class, in plan pixel coordinates (stored as half-pixels)
spec = {BUILD: ('b', 10, 0.7), CHURCH: ('c', 20, 0.7), OGOROD: ('o', 40, 1.2), GREEN: ('g', 60, 1.5), WATER: ('w', 60, 1.0)}
feats, nverts = [], 0
for c, (code, amin, eps) in spec.items():
    mask = (out == c).astype(np.uint8)
    if c in (OGOROD, GREEN, WATER): mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    cs, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if hier is None: continue
    hier = hier[0]
    for i, cnt in enumerate(cs):
        if hier[i][3] != -1 or cv2.contourArea(cnt) < amin: continue
        rings = []
        for j in [i] + [k for k in range(len(cs)) if hier[k][3] == i]:
            if j != i and cv2.contourArea(cs[j]) < 30: continue
            ap = cv2.approxPolyDP(cs[j], eps, True).reshape(-1, 2).astype(np.float32) + 0.5
            if len(ap) < 3: continue
            rings.append([int(round(x * 2)) for p in ap for x in p]); nverts += len(ap)
        if rings: feats.append([code] + rings)
import os, gzip
old = json.load(open(sys.argv[2], encoding='utf-8')) if os.path.exists(sys.argv[2]) else {}
keep = [f for f in old.get('f', []) if not str(f[0]).startswith('a')]   # hand-made areas (u…), streets and notes survive a rebuild
out = {'v': 2, 'img': 'plan1739-basmanny.jpg', 'box': [U0, V0, U1, V1], 'q': 2,
       'f': [['a%d' % i] + f for i, f in enumerate(feats)] + keep, 's': old.get('s', [])}
notes = {k: v for k, v in old.get('notes', {}).items() if any(str(f[0]) == k for f in keep)}
if notes: out['notes'] = notes
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
raw = open(sys.argv[2], 'rb').read()
print('features', len(feats), 'vertices', nverts, 'size', len(raw), 'gzip', len(gzip.compress(raw)))
from collections import Counter; print(Counter(f[0] for f in feats))
