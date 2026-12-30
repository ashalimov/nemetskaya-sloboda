"""Убранство дворца Лефорта (архив Lefort-podklet-1699): из моделей архива — два файла сайта.
   models/lefort-main.glb.gz — тот же корпус, что и был, но то, что при входе меняется, вынесено в узел Shut: створки парадной двери, глухие стены сеней, стены трёх проездов
     без поперечного хода. Снаружи корпус рисуется целиком и выглядит как прежде; внутри дворца Shut не рисуется.
   lefort-pokoi.glb — всё, что внутри: узлы Upper (парадный этаж), Lower (подклет) и Drive (стены проездов и сеней с проходами). Ни одна грань не упрощена и не выброшена, повторы
     мебели остаются повторами; картинки — те же байты. В extras.pokoi файла — то, что нужно сайту для прогулки: foot — тени под мебелью (прямоугольники из source/gl.js),
     stop — где не пройти (integration/navigation.mjs), open — где пройти под залом, rooms — подписи комнат (pokoi.json рядом).
       python3 tools/lefort/pokoi.py папка_архива models/lefort-main.glb.gz /tmp/pokoi/lefort-pokoi.glb
       python3 tools/glb_web.py /tmp/pokoi/lefort-pokoi.glb models/lefort-pokoi.glb.gz --tight 8192 --exact --share models/lefort-main.glb.gz
Корпус берётся тоже из архива (lefort-main.glb.gz — он побайтно тот, что стоял на сайте), проходы — разность lefort-open.glb и его. Нужен NumPy."""
import ast, gzip, json, os, re, struct, sys
import numpy as np
CT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


class Glb:
    def __init__(s, path):
        b = open(path, 'rb').read(); b = gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b; n = struct.unpack('<I', b[12:16])[0]; s.J, s.B = json.loads(b[20:20 + n]), bytearray(b[28 + n:])

    def acc(s, i):
        a = s.J['accessors'][i]; v = s.J['bufferViews'][a['bufferView']]; t = np.dtype(CT[a['componentType']]); k = NC[a['type']]
        return np.ndarray((a['count'], k), t, buffer=bytes(s.B), offset=v.get('byteOffset', 0) + a.get('byteOffset', 0), strides=(v.get('byteStride', 0) or k * t.itemsize, t.itemsize)).copy()

    def put(s, x, kind=None):
        """новый массив: сам в своём куске; координатам — границы"""
        s.B += b'\0' * (-len(s.B) % 4); s.J['bufferViews'].append({'buffer': 0, 'byteOffset': len(s.B), 'byteLength': x.nbytes}); s.B += x.tobytes()
        a = {'bufferView': len(s.J['bufferViews']) - 1, 'componentType': {v: k for k, v in CT.items()}[x.dtype.type], 'count': len(x), 'type': {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}[x.shape[1]]}
        if kind == 'POSITION': a.update(min=x.min(0).tolist(), max=x.max(0).tolist())
        s.J['accessors'].append(a); return len(s.J['accessors']) - 1

    def write(s, path):
        """только то, на что ссылаются узлы"""
        J = s.J; used = sorted({J['accessors'][i]['bufferView'] for m in J['meshes'] for p in m['primitives'] for i in [*p['attributes'].values(), p['indices']]} | {i['bufferView'] for i in J.get('images', []) if 'bufferView' in i})
        keep = sorted({i for m in J['meshes'] for p in m['primitives'] for i in [*p['attributes'].values(), p['indices']]}); na = {a: i for i, a in enumerate(keep)}; nv = {v: i for i, v in enumerate(used)}
        out = bytearray(); views = []
        for v in used: q = dict(J['bufferViews'][v]); o = q.get('byteOffset', 0); out += b'\0' * (-len(out) % 4); q['byteOffset'] = len(out); out += s.B[o:o + q['byteLength']]; views.append(q)
        J['accessors'] = [dict(J['accessors'][a], bufferView=nv[J['accessors'][a]['bufferView']]) for a in keep]; J['bufferViews'] = views
        for m in J['meshes']:
            for p in m['primitives']: p['attributes'] = {k: na[i] for k, i in p['attributes'].items()}; p['indices'] = na[p['indices']]
        for i in J.get('images', []): i['bufferView'] = nv[i['bufferView']]
        out += b'\0' * (-len(out) % 4); J['buffers'] = [{'byteLength': len(out)}]; j = json.dumps(J, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
        b = struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(out)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(out), 0x004E4942) + out
        open(path, 'wb').write(gzip.compress(b, 9, mtime=0) if path.endswith('.gz') else b); return b


def shell(G):
    """примитивы корпуса: материал → (примитив, номера вершин граней, точки граней)"""
    J = G.J; assert len(J['nodes']) == 1 and not {'matrix', 'translation', 'rotation', 'scale'} & set(J['nodes'][0]); out = {}
    for p in J['meshes'][J['nodes'][0]['mesh']]['primitives']: I = G.acc(p['indices']).reshape(-1, 3); out[J['materials'][p['material']]['name']] = (p, I, G.acc(p['attributes']['POSITION'])[I])
    return out


def drive(T):
    """стены и своды трёх проездов и их белокаменные рёбра: всё между фасадами, ниже зала. Сами фасады остаются в корпусе"""
    lo, hi = T.min(1), T.max(1); flat = (hi[:, 2] - lo[:, 2] < 1e-4) & ((np.abs(lo[:, 2] - 12.9) < 0.02) | (np.abs(lo[:, 2] + 10.5) < 0.02))
    return (np.abs(T[:, :, 0]).max(1) < 6.99) & (lo[:, 2] > -10.56) & (hi[:, 2] < 12.96) & (hi[:, 1] < 3.3) & ~flat


def piece(G, p, I, w):
    """грани w примитива p отдельным примитивом: вершины — только свои"""
    u, i = np.unique(I[w], return_inverse=True); return {'attributes': {k: G.put(G.acc(a)[u], k) for k, a in p['attributes'].items()}, 'indices': G.put(i.reshape(-1, 1).astype(np.uint16 if len(u) < 65535 else np.uint32)), 'material': p['material']}


def walks(src):
    """что нужно сайту, кроме самих комнат: читается как текст, скрипты архива не запускаются"""
    gl, nav = open(src + '/source/gl.js', encoding='utf8').read(), open(src + '/integration/navigation.mjs', encoding='utf8').read(); up, low = gl[gl.index('float occlusion'):gl.index('float lowAO')], gl[gl.index('float lowAO'):gl.index('// END shadows')]
    num = r'(-?[\d.]+)'; foot = lambda t: [[float(v) for v in m] for m in re.findall(r'fp\(p,vec2\(%s,%s\),vec2\(%s,%s\),%s,%s\)' % ((num,) * 6), t)]
    def rects(name):
        i = nav.index('[[' if name.isupper() else '[', nav.index('const %s' % name)); d, j = 0, i
        while True:
            d += {'[': 1, ']': -1}.get(nav[j], 0); j += 1
            if not d: return [[float(v) for v in r] for r in ast.literal_eval(re.sub(r'//[^\n]*', '', nav[i:j]).replace('\n', ' '))]
    both = lambda L: [r for q in L for r in ([q] if q[0] <= 0 else [q, [-q[1], -q[0], q[2], q[3]]])]      # в архиве стены заданы по |X|: [0, 9, …] — середина, ей нужна и левая половина
    whole = lambda L: [[-r[1], *r[1:]] if r[0] == 0 else r for r in L]
    up_stop, low_stop = both(whole(rects('solid'))) + both(rects('guard')) + rects('BLOCKERS'), both(rects('downstairs')) + rects('LOWER'); r = float(re.search(r'RADIUS = ([\d.]+)', nav).group(1))
    ways = [[c - 1.28, c + 1.28, -10.43, 13.64] for c in (-5, 0, 5)] + [[-10.72, 10.72, -5.5, -3.5]]; assert 'Math.min(u,Math.abs(u-5))<=1.28' in nav and 'z>=-10.43&&z<13.64' in nav and 'z>=-5.50&&z<=-3.50' in nav
    n = lambda L: [[round(v, 3) for v in q] for q in L]; print('тени под мебелью: %d и %d, стены и мебель: %d и %d' % (len(foot(up)), len(foot(low)), len(up_stop), len(low_stop)))
    return {'pad': r, 'foot': [n(foot(low)), n(foot(up))], 'stop': [n(low_stop), n(up_stop)], 'open': n(ways), 'rooms': json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pokoi.json'), encoding='utf8'))['rooms']}


def main(src, dst_shell, dst_rooms):
    A, O = Glb(src + '/models/lefort-main.glb.gz'), Glb(src + '/models/lefort-open.glb'); a, o = shell(A), shell(O); key = lambda T: [t.tobytes() for t in T]; shut, open_, say = [], [], {}
    for m, (p, I, T) in a.items():
        q, I2, T2 = o[m]; ka, ko = key(T), key(T2); sa, so = set(ka), set(ko); gone = np.array([k not in so for k in ka]) | drive(T); new = np.array([k not in sa for k in ko]) | drive(T2)
        assert sorted(k for k, g in zip(ka, gone) if not g) == sorted(k for k, g in zip(ko, new) if not g), m      # остальное у обоих корпусов общее
        if gone.any(): shut.append(piece(A, p, I, gone)); p['indices'] = A.put(I[~gone].reshape(-1, 1).astype(np.uint16)); say[m] = [int(gone.sum()), int(new.sum())]
        if new.any(): open_.append((q, I2, new))
    J = A.J; J['nodes'][0]['name'] = 'Palace'; J['meshes'].append({'name': 'Shut', 'primitives': shut}); J['nodes'].append({'name': 'Shut', 'mesh': len(J['meshes']) - 1}); J['scenes'][0]['nodes'].append(1)
    before = sum(len(T) for _, _, T in a.values()); b = A.write(dst_shell); after = sum(x['count'] for m in J['meshes'] for p in m['primitives'] for x in [J['accessors'][p['indices']]]) // 3; assert before == after, (before, after)
    print('корпус: %d граней, из них Shut %d; %s' % (after, sum(v[0] for v in say.values()), say))
    # --- комнаты: из полной сборки, корпус из неё не берём
    F = Glb(src + '/models/lefort-furnished.glb'); J = F.J; byname = {n.get('name'): i for i, n in enumerate(J['nodes'])}; floors = [('Upper', 'Reception_1699'), ('Lower', 'Podklet_1699')]
    old = J['nodes'][J['scenes'][0]['nodes'][0]]; assert 'Aksamitov' in old['name']; mats = {m['name']: i for i, m in enumerate(J['materials'])}; prims = []
    for q, I, w in open_: x = piece(O, q, I, w); prims.append({'attributes': {k: F.put(O.acc(i), k) for k, i in x['attributes'].items() if k != 'TANGENT'}, 'indices': F.put(O.acc(x['indices'])), 'material': mats[O.J['materials'][q['material']]['name']]})
    J['meshes'].append({'name': 'Drive', 'primitives': prims}); nodes = [{'name': 'Drive', 'mesh': len(J['meshes']) - 1}]; roots = [0]
    for new, was in floors:
        n = J['nodes'][byname[was]]; assert not {'matrix', 'translation', 'rotation', 'scale'} & set(n); me = len(nodes); nodes.append({'name': new, 'children': []}); roots.append(me)
        for c in n['children']: q = dict(J['nodes'][c]); assert 'children' not in q; nodes[me]['children'].append(len(nodes)); nodes.append(q)
    # земля под полом подклета: в ледниках между настилами щель шириной 38 см, в проездах — по 20 см у стен. В просмотрщике архива сквозь них видна подложка (source/arcades.py: Viewer / Backdrop
    # и Viewer / Joints) — здесь она же, но только внутри стен
    rock = next(i for i, t in enumerate(J['textures']) if J['images'][t['source']].get('name') == 'rock'); lin = lambda v: v / 12.92 if v < 0.04045 else ((v + 0.055) / 1.055) ** 2.4; ground = []
    for name, color, rough, y, rects in (('Ground under the floor', 'c4ae88', 0.88, 0.012, [(-38.55, -10.9, -9.55, 9.9), (10.9, 38.55, -9.55, 9.9)]), ('Ground under the drives', '837567', 0.98, 0.034, [(c - 1.95, c + 1.95, -10.49, 12.875) for c in (-5, 0, 5)] + [(-10.9, 10.9, -5.75, -3.25)])):
        J['materials'].append({'name': name, 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorFactor': [lin(int(color[i:i + 2], 16) / 255) for i in (0, 2, 4)] + [1.0], 'roughnessFactor': rough, 'metallicFactor': 0, 'baseColorTexture': {'index': rock}}})
        P = np.array([p for a, b, c, d in rects for p in ((a, y, c), (a, y, d), (b, y, d), (b, y, c))], np.float32); I = np.array([4 * k + i for k in range(len(rects)) for i in (0, 1, 2, 0, 2, 3)], np.uint16)
        ground.append({'attributes': {'POSITION': F.put(P, 'POSITION'), 'NORMAL': F.put(np.tile(np.array([[0, 1, 0]], np.float32), (len(P), 1))), 'TEXCOORD_0': F.put((P[:, [2, 0]] * 0.69).astype(np.float32))}, 'indices': F.put(I.reshape(-1, 1)), 'material': len(J['materials']) - 1})
    J['meshes'].append({'name': 'Ground', 'primitives': ground}); nodes[roots[2]]['children'].append(len(nodes)); nodes.append({'name': 'Ground', 'mesh': len(J['meshes']) - 1})
    J['nodes'] = nodes; J['scenes'] = [{'nodes': roots}]; J['scene'] = 0; used = sorted({n['mesh'] for n in nodes if 'mesh' in n}); nm = {m: i for i, m in enumerate(used)}; J['meshes'] = [J['meshes'][m] for m in used]
    for n in nodes:
        if 'mesh' in n: n['mesh'] = nm[n['mesh']]
    mu = sorted({p['material'] for m in J['meshes'] for p in m['primitives']}); mm = {m: i for i, m in enumerate(mu)}; J['materials'] = [J['materials'][m] for m in mu]
    for m in J['meshes']:
        for p in m['primitives']: p['material'] = mm[p['material']]
    for m in J['materials']: m.pop('normalTexture', None)      # свет в комнатах — свой (palaceLight), рельеф кирпича ему не нужен
    tu = sorted({m['pbrMetallicRoughness']['baseColorTexture']['index'] for m in J['materials'] if 'baseColorTexture' in m['pbrMetallicRoughness']}); iu = sorted({J['textures'][t]['source'] for t in tu}); im = {x: i for i, x in enumerate(iu)}
    J['textures'] = [dict(J['textures'][t], source=im[J['textures'][t]['source']]) for t in tu]; J['images'] = [J['images'][i] for i in iu]; tm = {t: i for i, t in enumerate(tu)}
    for m in J['materials']:
        if 'baseColorTexture' in m['pbrMetallicRoughness']: m['pbrMetallicRoughness']['baseColorTexture']['index'] = tm[m['pbrMetallicRoughness']['baseColorTexture']['index']]
    J['extras'] = {'pokoi': walks(src)}; b = F.write(dst_rooms); tri = lambda m: sum(J['accessors'][p['indices']]['count'] // 3 for p in J['meshes'][m]['primitives'])
    print('комнаты: %d предметов, %d сеток, %d граней (на экране %d), %.1f МБ до упаковки' % (len(nodes) - 4, len(J['meshes']), sum(map(tri, range(len(J['meshes'])))), sum(tri(n['mesh']) for n in nodes if 'mesh' in n), len(b) / 1e6))


if __name__ == '__main__':
    if len(sys.argv) != 4: raise SystemExit(__doc__)
    main(*sys.argv[1:])
