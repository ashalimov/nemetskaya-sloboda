"""Web copy of a 3D model (.glb, glTF 2.0) for the site's 3D view.

Textures larger than MAX px (default 1024) are scaled down and saved again as JPEG (colour — quality 84, normal maps — 85 without
chroma subsampling); geometry, materials and the rest stay as they are. The result is gzipped: the site unpacks .glb.gz itself,
so a phone downloads about half as much (floats of the geometry pack well, JPEG does not).

Usage: python3 tools/glb_web.py source.glb models/name.glb.gz [MAX]
Needs Pillow."""
import gzip
import io
import json
import struct
import sys

from PIL import Image


def web_copy(src, max_px=1024):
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
        pad = (-off) % 4
        if pad:
            chunks.append(b'\0' * pad)
            off += pad
        v['byteOffset'] = off
        v['byteLength'] = len(data)
        chunks.append(data)
        off += len(data)
    newbin = b''.join(chunks)
    newbin += b'\0' * ((-len(newbin)) % 4)
    J['buffers'] = [{'byteLength': len(newbin)}]
    js = json.dumps(J, separators=(',', ':'), ensure_ascii=False).encode('utf8')
    js += b' ' * ((-len(js)) % 4)
    head = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(newbin))
    return head + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(newbin), b'BIN\0') + newbin


if __name__ == '__main__':
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    glb = web_copy(sys.argv[1], int(sys.argv[3]) if len(sys.argv) > 3 else 1024)
    dst = sys.argv[2]
    data = gzip.compress(glb, 9, mtime=0) if dst.endswith('.gz') else glb
    open(dst, 'wb').write(data)
    print(f'{dst}: {len(glb):,} B glb, {len(data):,} B written')
