"""Web copy of a 3D model (.glb, glTF 2.0) for the site's 3D view.

Textures larger than MAX px (default 1024) are scaled down and saved again as JPEG (colour — quality 84, normal maps — 85 without
chroma subsampling); geometry, materials and the rest stay as they are. In pictures with transparency (leaves) the colour under the
transparent pixels, usually white, is taken from the leaves around: the small copies a graphics card makes for the distance would
mix that white in, and far trees would turn pale. The result is gzipped: the site unpacks .glb.gz itself,
so a phone downloads about half as much (floats of the geometry pack well, JPEG does not).

Usage: python3 tools/glb_web.py source.glb models/name.glb.gz [MAX] [--share models/main.glb.gz]... [--nodes a,b | --without a,b] [--pack | --tight N] [--exact]
--share (may be repeated): pictures that are byte for byte the same as in that (already web) file are left out and marked
extras.same = "length:FNV-1a"; the site takes them from that file, so it must be loaded before the model: it is the model's main
building (MODELS: with), the file named in its tex, or a file that one needs itself. For the wings of the Lefort Palace:
python3 tools/glb_web.py lefort-wings.glb models/lefort-wings.glb.gz --share models/lefort-main.glb.gz
For the Annenhof palaces (tex: 'golovin', and the Golovin estate needs the Lefort Palace, so both files are there):
python3 tools/glb_web.py annenhof-summer.glb models/annenhof-summer.glb.gz --share models/lefort-main.glb.gz --share models/golovin-1739.glb.gz
--nodes / --without: take only these top nodes of the scene, or all but these, with just the meshes, materials and pictures they
need. The chambers of place 2 came in one file with their first yard and stand here without it; Bidloo's garden stands without the
river, which the site draws from the markup:
python3 tools/glb_web.py anna-mons.glb models/anna-mons.glb.gz --share models/lefort-main.glb.gz --nodes house_walls,house_roof,house_porch,house_back_steps
--pack: a fifth off a file full of leaves and fences. Normals and tangents become signed bytes (KHR_mesh_quantization: to half a
degree), coordinates are rounded to a millimetre (1/1024 m, still floats). Nothing changes to the eye:
python3 tools/glb_web.py bidloo.glb models/bidloo.glb.gz --share models/lefort-main.glb.gz --without river_context --pack
--tight N: instead of --pack, for a model of hundreds of thousands of small faces. Nothing is left out, coordinates are rounded to 1/N of a
metre (8192 — an eighth of a millimetre), and the numbers are written so that gzip packs them three times better: vertices and picture
coordinates as differences from the previous vertex, indices counted back from the newest vertex, every number byte by byte. Such a
file is opened only by the site itself (extension SLOBODA_tight, glbLoosen in index.html), other programs will refuse it:
python3 tools/glb_web.py yab2.glb models/dva-yabloka.glb.gz 512 --tight 8192 --nodes House,Yard,Shut
--exact: not a single pixel of the pictures changes. JPEGs go byte for byte, PNGs become lossless WebP when that is smaller (a third off;
checked pixel by pixel), nothing is scaled down. For the rooms of the Lefort Palace (tools/lefort/pokoi.py):
python3 tools/glb_web.py pokoi/lefort-pokoi.glb models/lefort-pokoi.glb.gz --tight 8192 --exact --share models/lefort-main.glb.gz
Needs Pillow; pictures with transparency, --pack and --tight need NumPy."""
import gzip
import io
import json
import struct
import sys

from PIL import Image


def fnv(data):
    h = 2166136261
    for x in data:
        h = ((h ^ x) * 16777619) & 0xFFFFFFFF
    return f'{len(data)}:{h}'


def images_of(path):
    """Keys (length:FNV-1a) of the pictures embedded in a .glb or .glb.gz."""
    b = open(path, 'rb').read()
    if b[:2] == b'\x1f\x8b':
        b = gzip.decompress(b)
    jl = struct.unpack_from('<I', b, 12)[0]
    J = json.loads(b[20:20 + jl])
    binc = b[20 + jl + 8:]
    out = set()
    for im in J.get('images', []):
        if 'bufferView' in im:
            v = J['bufferViews'][im['bufferView']]
            out.add(fnv(binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]))
    return out


def bleed(im):
    """The same picture with the colour of the opaque pixels spread under the transparent ones; the transparency itself is untouched."""
    import numpy as np
    a = np.asarray(im.convert('RGBA')).astype(np.float64)
    w = (a[..., 3] >= 250).astype(np.float64)
    steps, c = [], np.dstack([a[..., :3] * w[..., None], w])     # colour times weight, weight; every step is half the size
    while min(c.shape[:2]) > 1:
        steps.append(c)
        h, k = c.shape[0] // 2 * 2, c.shape[1] // 2 * 2
        c = c[:h:2, :k:2] + c[1:h:2, :k:2] + c[:h:2, 1:k:2] + c[1:h:2, 1:k:2]
    fill = c[..., :3] / np.maximum(c[..., 3:], 1e-9)
    for c in reversed(steps):                                   # back up: where there is no colour of its own, that of the smaller copy
        h, k = c.shape[:2]
        up = np.asarray(Image.fromarray(np.clip(fill, 0, 255).astype(np.uint8)).resize((k, h), Image.BILINEAR)).astype(np.float64)
        fill = np.where(c[..., 3:] > 0, c[..., :3] / np.maximum(c[..., 3:], 1e-9), up)
    return Image.fromarray(np.dstack([np.clip(fill, 0, 255), a[..., 3]]).round().astype(np.uint8), 'RGBA')


def prune(J, names, without):
    """Leave only the named top nodes (or all but them); drop and renumber what nothing refers to any more."""
    if J.get('skins') or J.get('animations'):
        raise SystemExit('--nodes: files with skins or animations are not supported')
    sc = J['scenes'][J.get('scene', 0)]
    top = [J['nodes'][i].get('name') for i in sc['nodes']]
    lost = [n for n in names if n not in top]
    if lost:
        raise SystemExit('no such top nodes: ' + ', '.join(lost))
    sc['nodes'] = [i for i in sc['nodes'] if (J['nodes'][i].get('name') in names) != without]
    J['scenes'], J['scene'] = [{k: v for k, v in sc.items() if k != 'extras'}], 0
    used = {k: [] for k in ('nodes', 'meshes', 'materials', 'textures', 'accessors', 'images', 'samplers')}

    def use(kind, i):
        if i is not None and i not in used[kind]:
            used[kind].append(i)
            return True
        return False

    def tex_infos(x):                                          # every {'index': n} of a material, extensions included
        if isinstance(x, dict):
            for k, v in x.items():
                if k.endswith('Texture') and isinstance(v, dict) and 'index' in v:
                    yield v
                yield from tex_infos(v)
        elif isinstance(x, list):
            for v in x:
                yield from tex_infos(v)

    stack = list(J['scenes'][0]['nodes'])
    while stack:
        i = stack.pop(0)
        if use('nodes', i):
            stack += J['nodes'][i].get('children', [])
            use('meshes', J['nodes'][i].get('mesh'))
    for m in used['meshes']:
        for pr in J['meshes'][m]['primitives']:
            for a in list(pr['attributes'].values()) + [pr.get('indices')] + [a for t in pr.get('targets', []) for a in t.values()]:
                use('accessors', a)
            use('materials', pr.get('material'))
    for m in used['materials']:
        for t in tex_infos(J['materials'][m]):
            use('textures', t['index'])
    src_of = lambda t: [t] + [e for e in t.get('extensions', {}).values() if 'source' in e]
    for t in used['textures']:
        for s in src_of(J['textures'][t]):
            use('images', s.get('source'))
        use('samplers', J['textures'][t].get('sampler'))
    new = {k: {old: n for n, old in enumerate(sorted(v))} for k, v in used.items()}
    for k, v in used.items():
        if J.get(k):
            J[k] = [J[k][i] for i in sorted(v)]
            if not J[k]:
                del J[k]
    J['scenes'][0]['nodes'] = [new['nodes'][i] for i in J['scenes'][0]['nodes']]
    for n in J['nodes']:
        if 'children' in n:
            n['children'] = [new['nodes'][i] for i in n['children']]
        if 'mesh' in n:
            n['mesh'] = new['meshes'][n['mesh']]
    for m in J.get('meshes', []):
        for pr in m['primitives']:
            pr['attributes'] = {k: new['accessors'][a] for k, a in pr['attributes'].items()}
            for t in pr.get('targets', []):
                for k in t:
                    t[k] = new['accessors'][t[k]]
            if 'indices' in pr:
                pr['indices'] = new['accessors'][pr['indices']]
            if 'material' in pr:
                pr['material'] = new['materials'][pr['material']]
    for m in J.get('materials', []):
        for t in list(tex_infos(m)):
            t['index'] = new['textures'][t['index']]
    for t in J.get('textures', []):
        for s in src_of(t):
            if 'source' in s:
                s['source'] = new['images'][s['source']]
        if 'sampler' in t:
            t['sampler'] = new['samplers'][t['sampler']]
    keep = {x['bufferView'] for k in ('accessors', 'images') for x in J.get(k, []) if 'bufferView' in x} | {g['view'] for g in glows(J)}
    for i, v in enumerate(J['bufferViews']):
        if i not in keep:
            v['_drop'] = True


def glows(J):
    """The light of the rooms (tools/glb_glow.py): kept in extras.glow of a node, with a buffer view of its own."""
    return [n['extras']['glow'] for n in J.get('nodes', []) if 'glow' in n.get('extras', {})]


def pack(J, binc):
    """Normals and tangents as signed bytes, coordinates rounded to 1/1024 m. Returns {buffer view: its new bytes}."""
    import numpy as np
    count = {}
    for a in J['accessors']:
        count[a['bufferView']] = count.get(a['bufferView'], 0) + 1
    out = {}
    for m in J['meshes']:
        for pr in m['primitives']:
            for name, k in (('POSITION', 3), ('NORMAL', 3), ('TANGENT', 4)):
                a = J['accessors'][pr['attributes'][name]] if name in pr['attributes'] else None
                if not a or a['bufferView'] in out or a['componentType'] != 5126:
                    continue
                v = J['bufferViews'][a['bufferView']]
                if count[a['bufferView']] > 1 or v.get('byteStride') or a.get('byteOffset'):
                    raise SystemExit('--pack: every attribute must have a buffer view of its own')
                r = np.frombuffer(binc, '<f4', count=a['count'] * k, offset=v.get('byteOffset', 0)).reshape(-1, k)
                if name == 'POSITION':
                    r = (np.round(r * 1024) / 1024).astype('<f4')
                    a['min'], a['max'] = [float(x) for x in r.min(0)], [float(x) for x in r.max(0)]
                    out[a['bufferView']] = r.tobytes()
                    continue
                q = np.zeros((len(r), 4), np.int8)               # a vertex attribute takes a multiple of four bytes
                q[:, :k] = np.round(np.clip(r, -1, 1) * 127)
                a.update(componentType=5120, normalized=True)
                a.pop('min', None)
                a.pop('max', None)
                v['byteStride'] = 4
                out[a['bufferView']] = q.tobytes()
    for key in ('extensionsUsed', 'extensionsRequired'):
        J[key] = sorted(set(J.get(key, [])) | {'KHR_mesh_quantization'})
    return out


def tight(J, binc, grid):
    """Geometry as differences, byte planes one after another (see --tight). Returns {buffer view: its new bytes}, of the same length."""
    import numpy as np

    def planes(x, size):                                       # all the lowest bytes, then all the next ones, …
        return np.frombuffer(x.astype(f'<u{size}').tobytes(), np.uint8).reshape(-1, size).T.tobytes()

    out = {}
    for g in glows(J):                                         # four bytes of a cell, each as the difference from the cell before
        v = J['bufferViews'][g['view']]
        x = np.frombuffer(binc, np.uint8, count=v['byteLength'], offset=v.get('byteOffset', 0)).reshape(-1, 4)
        v['extensions'] = {'SLOBODA_tight': {'k': 'byte', 'n': 4}}
        out[g['view']] = np.diff(x, axis=0, prepend=np.zeros((1, 4), np.uint8)).T.tobytes()
    for m in J['meshes']:
        for pr in m['primitives']:
            for name, i in list(pr['attributes'].items()) + [('indices', pr.get('indices'))]:
                a = J['accessors'][i] if i is not None else None
                if not a or a['bufferView'] in out:
                    continue
                v, off = J['bufferViews'][a['bufferView']], J['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)
                if name == 'indices' and a['componentType'] in (5123, 5125):
                    size = 2 if a['componentType'] == 5123 else 4
                    x = np.frombuffer(binc, f'<u{size}', count=a['count'], offset=off).astype(np.int64)
                    back = np.maximum.accumulate(np.concatenate([[0], x[:-1] + 1])) - x
                    if (back < 0).any():                         # vertices are not in the order of their first use: leave as is
                        continue
                    out[a['bufferView']], how = planes(back, size), {'k': 'index', 's': size}
                elif a['componentType'] == 5126 and a['type'] in ('VEC2', 'VEC3') and not v.get('byteStride'):
                    k, g = int(a['type'][3]), grid if name == 'POSITION' else grid * 2
                    x = np.round(np.frombuffer(binc, '<f4', count=a['count'] * k, offset=off).reshape(-1, k).astype(np.float64) * g).astype(np.int64)
                    if name == 'POSITION':
                        a['min'], a['max'] = [float(q) for q in x.min(0) / g], [float(q) for q in x.max(0) / g]
                    d = np.diff(x, axis=0, prepend=np.zeros((1, k), np.int64))
                    z = (d << 1) ^ (d >> 63)
                    if np.abs(x).max() >= 1 << 24 or z.max() >= 1 << 32:
                        raise SystemExit('--tight: coordinates are too big for this grid')
                    out[a['bufferView']], how = b''.join(planes(z[:, c], 4) for c in range(k)), {'k': 'float', 'n': k, 'g': g}
                else:
                    continue
                if len(out[a['bufferView']]) != v['byteLength']:
                    raise SystemExit('--tight: every attribute must have a buffer view of its own')
                v['extensions'] = {'SLOBODA_tight': how}
    for key in ('extensionsUsed', 'extensionsRequired'):
        J[key] = sorted(set(J.get(key, [])) | {'SLOBODA_tight'})
    return out


def lossless(data, im):
    """A PNG as lossless WebP (None if it is not smaller), after comparing every pixel with the original."""
    mode = 'RGBA' if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info else 'RGB'
    a, out = im.convert(mode), io.BytesIO()
    a.save(out, 'WEBP', lossless=True, quality=100, method=6, exact=True)
    b = Image.open(io.BytesIO(out.getvalue())).convert(mode)
    if b.size != a.size or b.tobytes() != a.tobytes():
        raise SystemExit('--exact: the WebP copy differs from the picture')
    return out.getvalue() if out.tell() < len(data) else None


def web_copy(src, max_px=1024, share=frozenset(), nodes=None, without=False, packed=False, grid=0, exact=False):
    b = open(src, 'rb').read()
    if b[:4] != b'glTF' or struct.unpack_from('<I', b, 4)[0] != 2:
        raise SystemExit(src + ': not a glTF 2.0 binary (.glb)')
    jl = struct.unpack_from('<I', b, 12)[0]
    J = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack_from('<I', b, o)[0]
    binc = b[o + 8:o + 8 + bl]
    if nodes:
        prune(J, nodes, without)
    views = J.get('bufferViews', [])
    small = tight(J, binc, grid) if grid else pack(J, binc) if packed else {}
    images = {im['bufferView']: k for k, im in enumerate(J.get('images', [])) if 'bufferView' in im}
    normal = {J['textures'][m['normalTexture']['index']]['source'] for m in J.get('materials', []) if 'normalTexture' in m}
    chunks, off = [], 0
    for i, v in enumerate(views):
        if v.get('_drop'):
            continue
        data = small.get(i) or binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        if i in images:
            k = images[i]
            im = Image.open(io.BytesIO(data))
            w, h = im.size
            if exact:
                new = lossless(data, im) if im.format == 'PNG' else None
                if new:
                    print(f"  image {k} {J['images'][k].get('name', '')}: {w}×{h}, {im.mode} PNG {len(data):,} B → lossless WebP {len(new):,} B")
                    data = new
                    J['images'][k]['mimeType'] = 'image/webp'
                    for t in J['textures']:
                        if t.get('source') == k:
                            t.setdefault('extensions', {})['EXT_texture_webp'] = {'source': t.pop('source')}
                    for key in ('extensionsUsed', 'extensionsRequired'):
                        J[key] = sorted(set(J.get(key, [])) | {'EXT_texture_webp'})
            elif max(w, h) > max_px and im.mode in ('RGB', 'L'):          # images with alpha stay as they are
                s = max_px / max(w, h)
                im = im.convert('RGB').resize((round(w * s), round(h * s)), Image.LANCZOS)
                out = io.BytesIO()
                im.save(out, 'JPEG', quality=85 if k in normal else 84, optimize=True, subsampling=0 if k in normal else 2)
                data = out.getvalue()
                J['images'][k]['mimeType'] = 'image/jpeg'
                print(f"  image {k} {J['images'][k].get('name', '')}: {w}×{h} → {im.size[0]}×{im.size[1]}, {len(data):,} B")
            elif im.mode == 'RGBA':
                out = io.BytesIO()
                bleed(im).save(out, 'PNG', optimize=True)
                data = out.getvalue()
                J['images'][k]['mimeType'] = 'image/png'
                print(f"  image {k} {J['images'][k].get('name', '')}: colour under the transparent pixels filled, {len(data):,} B")
            key = fnv(data)
            if key in share:                                   # the same picture is in the main building's file: leave it out
                J['images'][k].pop('bufferView')
                J['images'][k].setdefault('extras', {})['same'] = key
                print(f"  image {k} {J['images'][k].get('name', '')}: shared with the main building ({key})")
                data = b''
                v['_drop'] = True
        if v.get('_drop'):
            continue
        pad = (-off) % 4
        if pad:
            chunks.append(b'\0' * pad)
            off += pad
        v['byteOffset'] = off
        v['byteLength'] = len(data)
        chunks.append(data)
        off += len(data)
    # buffer views of left-out pictures go away; the rest are renumbered
    keep = [i for i, v in enumerate(views) if not v.get('_drop')]
    remap = {old: new for new, old in enumerate(keep)}
    J['bufferViews'] = [views[i] for i in keep]
    for a in J.get('accessors', []):
        if 'bufferView' in a:
            a['bufferView'] = remap[a['bufferView']]
    for im in J.get('images', []):
        if 'bufferView' in im:
            im['bufferView'] = remap[im['bufferView']]
    for g in glows(J):
        g['view'] = remap[g['view']]
    newbin = b''.join(chunks)
    newbin += b'\0' * ((-len(newbin)) % 4)
    J['buffers'] = [{'byteLength': len(newbin)}]
    js = json.dumps(J, separators=(',', ':'), ensure_ascii=False).encode('utf8')
    js += b' ' * ((-len(js)) % 4)
    head = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(newbin))
    return head + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(newbin), b'BIN\0') + newbin


if __name__ == '__main__':
    args = sys.argv[1:]
    share = frozenset()
    while '--share' in args:
        i = args.index('--share')
        share |= images_of(args[i + 1])
        del args[i:i + 2]
    nodes, without = None, False
    for opt in ('--nodes', '--without'):
        if opt in args:
            i = args.index(opt)
            nodes, without = args[i + 1].split(','), opt == '--without'
            del args[i:i + 2]
    packed, exact = '--pack' in args, '--exact' in args
    args = [a for a in args if a not in ('--pack', '--exact')]
    grid = 0
    if '--tight' in args:
        i = args.index('--tight')
        grid = int(args[i + 1])
        del args[i:i + 2]
    if len(args) < 2:
        raise SystemExit(__doc__)
    glb = web_copy(args[0], int(args[2]) if len(args) > 2 else 1024, share, nodes, without, packed, grid, exact)
    dst = args[1]
    data = gzip.compress(glb, 9, mtime=0) if dst.endswith('.gz') else glb
    open(dst, 'wb').write(data)
    print(f'{dst}: {len(glb):,} B glb, {len(data):,} B written')
