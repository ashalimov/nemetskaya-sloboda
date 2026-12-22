"""Web copy of a 3D model (.glb, glTF 2.0) for the site's 3D view.

Textures larger than MAX px (default 1024) are scaled down and saved again as JPEG (colour — quality 84, normal maps — 85 without
chroma subsampling); geometry, materials and the rest stay as they are. The result is gzipped: the site unpacks .glb.gz itself,
so a phone downloads about half as much (floats of the geometry pack well, JPEG does not).

Usage: python3 tools/glb_web.py source.glb models/name.glb.gz [MAX] [--share models/main.glb.gz]...
--share (may be repeated): pictures that are byte for byte the same as in that (already web) file are left out and marked
extras.same = "length:FNV-1a"; the site takes them from that file, so it must be loaded before the model: it is the model's main
building (MODELS: with), the file named in its tex, or a file that one needs itself. For the wings of the Lefort Palace:
python3 tools/glb_web.py lefort-wings.glb models/lefort-wings.glb.gz --share models/lefort-main.glb.gz
For the Annenhof palaces (tex: 'golovin', and the Golovin estate needs the Lefort Palace, so both files are there):
python3 tools/glb_web.py annenhof-summer.glb models/annenhof-summer.glb.gz --share models/lefort-main.glb.gz --share models/golovin-usadba.glb.gz
Needs Pillow."""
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


def web_copy(src, max_px=1024, share=frozenset()):
    b = open(src, 'rb').read()
    if b[:4] != b'glTF' or struct.unpack_from('<I', b, 4)[0] != 2:
        raise SystemExit(src + ': not a glTF 2.0 binary (.glb)')
    jl = struct.unpack_from('<I', b, 12)[0]
    J = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack_from('<I', b, o)[0]
    binc = b[o + 8:o + 8 + bl]
    views = J.get('bufferViews', [])
    images = {im['bufferView']: k for k, im in enumerate(J.get('images', [])) if 'bufferView' in im}
    normal = {J['textures'][m['normalTexture']['index']]['source'] for m in J.get('materials', []) if 'normalTexture' in m}
    chunks, off = [], 0
    for i, v in enumerate(views):
        data = binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        if i in images:
            k = images[i]
            im = Image.open(io.BytesIO(data))
            w, h = im.size
            if max(w, h) > max_px and im.mode in ('RGB', 'L'):          # images with alpha stay as they are
                s = max_px / max(w, h)
                im = im.convert('RGB').resize((round(w * s), round(h * s)), Image.LANCZOS)
                out = io.BytesIO()
                im.save(out, 'JPEG', quality=85 if k in normal else 84, optimize=True, subsampling=0 if k in normal else 2)
                data = out.getvalue()
                J['images'][k]['mimeType'] = 'image/jpeg'
                print(f"  image {k} {J['images'][k].get('name', '')}: {w}×{h} → {im.size[0]}×{im.size[1]}, {len(data):,} B")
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
    if len(args) < 2:
        raise SystemExit(__doc__)
    glb = web_copy(args[0], int(args[2]) if len(args) > 2 else 1024, share)
    dst = args[1]
    data = gzip.compress(glb, 9, mtime=0) if dst.endswith('.gz') else glb
    open(dst, 'wb').write(data)
    print(f'{dst}: {len(glb):,} B glb, {len(data):,} B written')
