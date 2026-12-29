"""Свет комнат. Дневной свет входит в окна и отражается от стен; в углах, под мебелью и в складках его меньше. Без этого все поверхности освещены одинаково, и резьба сливается.
Геометрия не меняется, только грани, вывернутые наизнанку, поворачиваются лицом в комнату. К файлу добавляются два запаса чисел, сайт читает их в roomGlow (index.html):
   extras.glow у первого узла комнат — сетка клеток на весь дом: сколько света приходит в клетку и с какой стороны (4 байта: яркость по логарифму, направление);
   _SHADE у вершин комнат — насколько открыто вокруг, если смотреть на ладонь: складки штор, резьба, корешки книг (1 байт).
       g++ -O3 -march=native -shared -fPIC -pthread -o /tmp/usadby/bake.so tools/bake.cpp
       python3 tools/glb_glow.py /tmp/usadby/bake.so /tmp/usadby/yab1.glb /tmp/usadby/yab2.glb /tmp/usadby/yab3.glb tools/usadby/yabloki.json      (5 минут)
yab1.glb — модель со всеми гранями (по ней видно, где стены), yab2.glb — после glb_light.js, yab3.glb — то же со светом. Раздел glow рецепта: nodes — узлы комнат; shut и open —
створки закрытых и открытых дверей; clear — стёкла; air — коробки, где комнаты вообще бывают (x, y, z); box — вся сетка; step — клетка, м; hand — «ладонь», м;
lamps — фонари и свечи: x, y, z и сила. Нужны NumPy и Pillow."""
import ctypes, io, json, os, struct, sys, time
import numpy as np
from PIL import Image
CT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}; RANGE = 9
T0 = time.time(); say = lambda *a: print('%4d с ' % (time.time() - T0), *a, flush=True); ptr = lambda a: a.ctypes.data_as(ctypes.c_void_p); F = ctypes.c_float


class Glb:
    def __init__(s, path): b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; s.J, s.B = json.loads(b[20:20 + n]), b[28 + n:]

    def acc(s, i):
        a = s.J['accessors'][i]; v = s.J['bufferViews'][a['bufferView']]; t, k = CT[a['componentType']], NC[a['type']]; st = v.get('byteStride', 0) // np.dtype(t).itemsize or k
        x = np.frombuffer(s.B, t, count=(a['count'] - 1) * st + k, offset=v.get('byteOffset', 0) + a.get('byteOffset', 0)); return np.lib.stride_tricks.as_strided(x, (a['count'], k), (st * x.itemsize, x.itemsize))

    def prims(s): return [(nd['name'], p, s.J['materials'][p['material']]) for nd in s.J['nodes'] for p in s.J['meshes'][nd['mesh']]['primitives']]
    def tris(s, p): return s.acc(p['attributes']['POSITION'])[s.acc(p['indices']).reshape(-1, 3)]

    def tones(s):
        """какую долю света отдаёт каждый треугольник примитива: цвет вершин × средний цвет картинки"""
        out = {}
        for i, m in enumerate(s.J['materials']):
            pb = m.get('pbrMetallicRoughness', {}); c = np.array(pb.get('baseColorFactor', [1] * 4)[:3], float); t = pb.get('baseColorTexture')
            if t: v = s.J['bufferViews'][s.J['images'][s.J['textures'][t['index']]['source']]['bufferView']]; o = v.get('byteOffset', 0); c = c * ((np.asarray(Image.open(io.BytesIO(s.B[o:o + v['byteLength']])).convert('RGB').resize((64, 64)), float) / 255) ** 2.2).mean((0, 1))
            out[i] = c * [.2126, .7152, .0722]
        return lambda p: (s.acc(p['attributes']['COLOR_0'])[s.acc(p['indices']).reshape(-1, 3), :3].mean(1) / 65535 @ out[p['material']]) if 'COLOR_0' in p['attributes'] else np.full(s.J['accessors'][p['indices']]['count'] // 3, out[p['material']].sum())


def turn_out(I, score, P):
    """вывернутые грани: их видно только с изнанки. Чего лучи не застали или задели мало — как большинство в том же куске (связанном точками)"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    _, v = np.unique(np.round(P * 5000).astype(np.int64) @ np.array([1, 1 << 21, 1 << 42]), return_inverse=True); v = v.ravel()[I]; n = v.max() + 1
    lab = connected_components(coo_matrix((np.ones(len(v) * 2), (np.r_[v[:, 0], v[:, 1]], np.r_[v[:, 1], v[:, 2]])), shape=(n, n)), directed=False)[1][v[:, 0]]
    whole = np.bincount(lab, np.sign(score) * np.minimum(np.abs(score), 20), lab.max() + 1)[lab]; return np.where(np.abs(score) >= 4, score, whole) < 0


def near(v, w, link=None):
    """сумма по шести соседям: v с весами w; link — сквозь какие стороны клетки связаны (стена между ними — нет)"""
    a, n = np.zeros_like(v), np.zeros(w.shape)
    for ax in range(3):
        lo, hi = [slice(None)] * 3, [slice(None)] * 3; lo[ax], hi[ax] = slice(None, -1), slice(1, None); lo, hi = tuple(lo), tuple(hi); l = 1. if link is None else link[ax][lo]
        for p, q in ((lo, hi), (hi, lo)): k = w[q] * l; a[p] += v[q] * k[..., None]; n[p] += k
    return a, n


def spread(v, ok, turns):
    """клетки в стенах и за ними — по соседям: сперва вплотную, потом всё грубее, чтобы сжималось"""
    v = np.where(ok[..., None], v, 0); w = ok.astype(float)
    for _ in range(turns): a, n = near(v, w); m = (w == 0) & (n > 0); v[m] = a[m] / n[m][:, None]; w[m] = 1
    if w.all(): return v
    s = tuple((d + 1) // 2 * 2 for d in w.shape); V = np.zeros((*s, v.shape[-1])); W = np.zeros(s); V[:v.shape[0], :v.shape[1], :v.shape[2]] = v * w[..., None]; W[:w.shape[0], :w.shape[1], :w.shape[2]] = w
    cut = lambda q: q.reshape(s[0] // 2, 2, s[1] // 2, 2, s[2] // 2, 2, *q.shape[3:]).sum((1, 3, 5)); A, N = cut(V), cut(W); low = spread(A / np.maximum(N, 1)[..., None], N > 0, 0) if min(N.shape) > 1 else np.broadcast_to(A.sum((0, 1, 2)) / N.sum(), A.shape)
    up = low.repeat(2, 0).repeat(2, 1).repeat(2, 2)[:v.shape[0], :v.shape[1], :v.shape[2]]; return np.where(w[..., None] > 0, v, up)


def main(lib, every, seen, dst, recipe):
    R = json.load(open(recipe)); hall, R = R['hall'], R['glow']; L = ctypes.CDLL(os.path.abspath(lib)); cpu = os.cpu_count() or 1; G = Glb(seen); scene = lambda T: (lambda t: L.scene(len(t), ptr(t)))(np.ascontiguousarray(T.reshape(len(T), 9), np.float32))
    glass = lambda m: m['name'] in R['clear'] or m.get('alphaMode') == 'BLEND'; h = R['step']; B = np.array(R['box'], float).reshape(3, 2)
    # --- где воздух: от каждой комнаты расходимся по клеткам, пока не упрёмся в стену, стекло или закрытую дверь
    D = np.ceil((B[:, 1] - B[:, 0]) / h).astype(np.int32); org = np.array([*(B.mean(1) - D * h / 2), h], np.float32); S = tuple(int(q) for q in D[::-1]); ax = [org[d] + (np.arange(D[d]) + .5) * h for d in range(3)]
    Z, Y, X = np.meshgrid(ax[2], ax[1], ax[0], indexing='ij'); C = np.stack([X, Y, Z], -1).reshape(-1, 3).astype(np.float32); A = Glb(every)
    scene(np.concatenate([A.tris(p) for n, p, m in A.prims() if n not in R['open'] and m['name'] not in R.get('beads', [])]))
    inside = np.any([np.all((C > np.array(b)[::2]) & (C < np.array(b)[1::2]), 1) for b in R['air']], 0); mark = np.where(inside, 0, 2).astype(np.uint8)
    q = np.array([[(r[0] + r[1]) / 2, r[4], (r[2] + r[3]) / 2] for r in hall['rooms']]); q = q[np.any([np.all((q > np.array(b)[::2]) & (q < np.array(b)[1::2]), 1) for b in R['air']], 0)]; c = np.floor((q - org[:3]) / h).astype(int); i = (c[:, 2] * D[1] + c[:, 1]) * D[0] + c[:, 0]; mark[i] = 1
    L.reach(ptr(D), ptr(org), ptr(mark)); air = mark == 1; say('клеток', S[::-1], 'из них воздух комнат:', int(air.sum()))
    # --- что видит луч: комнаты отражают пришедший свет, двор и небо светят сами
    tone = G.tones(); T, K, I = [], [], []
    for n, p, m in G.prims():
        if n in R['shut'] or glass(m): continue
        t = G.tris(p); T.append(t); K.append(tone(p) * (1 if n in R['nodes'] else .9)); I.append(np.full(len(t), n in R['nodes'], np.uint8))
    T, K, I = np.concatenate(T).astype(np.float32), np.concatenate(K).astype(np.float32), np.concatenate(I); scene(T); say('граней', len(T), '; комнаты отдают в среднем %.2f света' % K[I > 0].mean())
    P = np.ascontiguousarray(C[air]); vol = np.zeros((*S, 4), np.float32); ok = air.reshape(S); flow = lambda v: np.concatenate([v[..., :1], v[..., 1:] * v[..., :1]], -1); part = lambda v: np.concatenate([v[..., :1], v[..., 1:] / np.maximum(v[..., :1], 1e-9)], -1)

    lamp = np.array(R.get('lamps', []), np.float32).reshape(-1, 4)

    def turn(rays, vol):
        o = np.zeros((len(P), 4), np.float32); L.cells(len(P), ptr(P), rays, ptr(K), ptr(I), ptr(D), ptr(org), ptr(np.ascontiguousarray(vol, np.float32)), F(1), F(R.get('ground', .45)), len(lamp), ptr(lamp), ptr(o), cpu); v = np.zeros((*S, 4)); v[ok] = o; return v
    for k in range(R.get('turns', 6)): v = turn(96, vol); vol = part(spread(flow(v), ok, 3)); say('отражение', k + 1, ': в среднем %.4f' % v[ok][:, 0].mean())
    v = flow(turn(R.get('rays', 512), vol)); say('точный расчёт')
    # --- шум лучей сгладить, но не сквозь стены
    link = [np.zeros(S, float) for _ in range(3)]
    for ax_, d in ((0, 2), (1, 1), (2, 0)):
        e = np.zeros((len(P), 3), np.float32); e[:, d] = 1; o = np.zeros(len(P), np.float32); L.shade(len(P), ptr(P), ptr(e), 1, F(h), ptr(o), cpu); l = np.zeros(S); l[ok] = o >= 1; link[ax_] = l
    w = ok.astype(float)
    for _ in range(R.get('soft', 2)): a, n = near(v, w, link); v = np.where(ok[..., None], (a + v * 2) / (n + 2)[..., None], 0)
    v = part(spread(v, ok, 3)); a = v[..., :1]; top = float(np.percentile(a[ok], 99.8)); print('      свет в комнатах: темнее всего %.4f, посередине %.4f, у окон %.4f' % tuple(np.percentile(a[ok], [2, 50, 98])))
    data = np.concatenate([np.round(np.clip(1 + np.log2(np.maximum(a, 1e-9) / top) / RANGE, 0, 1) * 255), np.round(np.clip(v[..., 1:] / 2 + .5, 0, 1) * 62) * 4], -1).astype(np.uint8)
    # --- ладонь: у вершин комнат; большие гладкие грани (стена, пол) не темним — у них вершины только в углах
    score = np.zeros(len(T), np.int32); L.sides(len(P), ptr(P), R.get('looks', 96), len(T), ptr(score), cpu); J, B0, at0, flips = G.J, bytearray(G.B), 0, 0

    def rewrite(i, x):                                         # те же числа на том же месте, в другом порядке
        a = J['accessors'][i]; v = J['bufferViews'][a['bufferView']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride', 0) or x.itemsize * x.shape[1]; y = np.frombuffer(B0, np.uint8, count=(len(x) - 1) * st + x.itemsize * x.shape[1], offset=o)
        np.lib.stride_tricks.as_strided(y, (len(x), x.itemsize * x.shape[1]), (st, 1))[:] = np.ascontiguousarray(x).view(np.uint8).reshape(len(x), -1)
    for n, p, m in G.prims():
        if n in R['shut'] or glass(m): continue
        t = G.acc(p['indices']).reshape(-1, 3); s, at0 = score[at0:at0 + len(t)], at0 + len(t)
        if n not in R['nodes']: continue
        w = turn_out(t.astype(np.int64), s, G.acc(p['attributes']['POSITION'])); flips += w.sum(); t = np.where(w[:, None], t[:, [0, 2, 1]], t); _, f = np.unique(t, return_index=True); order = t.ravel()[np.sort(f)]; new = np.empty(len(order), t.dtype); new[order] = np.arange(len(order))
        data_ = {k: np.array(G.acc(i))[order] for k, i in p['attributes'].items()}; rewrite(p['indices'], new[t].reshape(-1, 1)); [rewrite(p['attributes'][k], x) for k, x in data_.items()]
    G.B = bytes(B0); say('повёрнуто лицом в комнату', int(flips), 'граней'); chunks, off = [G.B], len(G.B); R0 = R.get('hand', .16)

    def put(b):
        nonlocal off
        pad = -off % 4; chunks.append(b'\0' * pad + b); J['bufferViews'].append({'buffer': 0, 'byteOffset': off + pad, 'byteLength': len(b)}); off += pad + len(b); return len(J['bufferViews']) - 1
    for n, p, m in G.prims():
        if n not in R['nodes'] or glass(m): continue
        V = G.acc(p['attributes']['POSITION']).astype(float); t = G.acc(p['indices']).reshape(-1, 3).astype(np.int64); q = V[t]; f = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); s = np.linalg.norm(f, axis=1); i = t.ravel(); N = len(V)
        add = lambda x: np.stack([np.bincount(i, np.repeat(x[:, d], 3), N) for d in range(3)], 1); nr = add(f); nr /= np.maximum(np.linalg.norm(nr, axis=1), 1e-12)[:, None]; mid = add(q.mean(1) * s[:, None]) / np.maximum(np.bincount(i, np.repeat(s, 3), N), 1e-20)[:, None] - V; mid -= (mid * nr).sum(1)[:, None] * nr; l = np.maximum(np.linalg.norm(mid, axis=1), 1e-9)[:, None]      # из угла — чуть внутрь грани, но не под неё
        at = (V + mid / l * np.minimum(.004, l * .25) + nr * .001).astype(np.float32); o = np.zeros(N, np.float32); L.shade(N, ptr(np.ascontiguousarray(at)), ptr(np.ascontiguousarray(nr, np.float32)), R.get('fingers', 64), F(R0), ptr(o), cpu)
        big = np.zeros(N); side = np.linalg.norm(q - np.roll(q, 1, 1), axis=2).max(1); np.maximum.at(big, i, np.repeat(side, 3)); o = 1 - (1 - o) * np.clip((.45 - big) / .25, 0, 1)
        J['accessors'].append({'bufferView': put(np.round(np.clip(o, 0, 1) * 31).astype(np.uint8).tobytes()), 'componentType': 5121, 'count': N, 'type': 'SCALAR'}); p['attributes']['_SHADE'] = len(J['accessors']) - 1
    say('складки и резьба'); nd = next(x for x in J['nodes'] if x['name'] == R['nodes'][0]); nd.setdefault('extras', {})['glow'] = {'view': put(data.tobytes()), 'dim': D.tolist(), 'org': [round(float(x), 5) for x in org[:3]], 'step': h, 'range': RANGE}
    J['buffers'] = [{'byteLength': off}]; b = b''.join(chunks); b += b'\0' * (-len(b) % 4); j = json.dumps(J, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    open(dst, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(b)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(b), 0x004E4942) + b); say(dst, '%.1f МБ' % ((len(j) + len(b)) / 1e6))
    if os.environ.get('KEEP'): np.savez(os.environ['KEEP'], vol=v, ok=ok, org=org, D=D, top=top)


if __name__ == '__main__':
    if len(sys.argv) != 6: raise SystemExit(__doc__)
    main(*sys.argv[1:])
