"""Grams of filament for one model file, the way an A1 would print it.

Usage: python3 weigh.py FILE  ->  prints JSON {"grams": 123.4, "parts": N, "note": "..."}

STL, OBJ and STEP go straight into PrusaSlicer. Bambu Studio 3MF files use
components spread over several files, which PrusaSlicer can't open, so each
printable object is rebuilt into a plain binary STL first. Every object is
sliced on its own and the grams are added up, so a kit spread over several
plates is weighed in full. Nothing about the file is printed except the result.
"""
import json, os, re, struct, subprocess, sys, tempfile, zipfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, 'a1-pla.ini')
NS = {'m': 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'}
P_PATH = '{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path'


def mat(s):
    v = [float(x) for x in s.split()] if s else [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]
    # 3MF: m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32 (row vectors)
    return [[v[0], v[1], v[2]], [v[3], v[4], v[5]], [v[6], v[7], v[8]], [v[9], v[10], v[11]]]


def mul(a, b):  # apply a then b
    r = [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
    t = [sum(a[3][k] * b[k][j] for k in range(3)) + b[3][j] for j in range(3)]
    return r + [t]


def tf(p, m):
    return tuple(p[0] * m[0][j] + p[1] * m[1][j] + p[2] * m[2][j] + m[3][j] for j in range(3))


def three_mf_to_stls(path, outdir):
    z = zipfile.ZipFile(path)
    docs = {}

    def doc(name):
        name = name.lstrip('/')
        if name not in docs:
            docs[name] = ET.fromstring(z.read(name))
        return docs[name]

    def objects(name):
        return {o.get('id'): o for o in doc(name).iter('{%s}object' % NS['m'])}

    def tris(name, oid, m, out):
        o = objects(name).get(oid)
        if o is None:
            return
        mesh = o.find('m:mesh', NS)
        if mesh is not None:
            vs = [tf((float(v.get('x')), float(v.get('y')), float(v.get('z'))), m) for v in mesh.find('m:vertices', NS)]
            for t in mesh.find('m:triangles', NS):
                out.append((vs[int(t.get('v1'))], vs[int(t.get('v2'))], vs[int(t.get('v3'))]))
        comps = o.find('m:components', NS)
        if comps is not None:
            for c in comps:
                tris(c.get(P_PATH) or name, c.get('objectid'), mul(mat(c.get('transform')), m), out)

    root = '3D/3dmodel.model'
    files = []
    build = doc(root).find('m:build', NS)
    for i, item in enumerate(build if build is not None else []):
        out = []
        tris(item.get(P_PATH) or root, item.get('objectid'), mat(item.get('transform')), out)
        if not out:
            continue
        f = os.path.join(outdir, 'part%d.stl' % i)
        with open(f, 'wb') as fh:
            fh.write(b'\0' * 80 + struct.pack('<I', len(out)))
            for a, b, c in out:
                fh.write(struct.pack('<12fH', 0, 0, 0, *a, *b, *c, 0))
        files.append(f)
    return files


def slice_grams(model, workdir):
    out = os.path.join(workdir, 'out.gcode')
    if os.path.exists(out):
        os.remove(out)
    subprocess.run(['prusa-slicer', '--export-gcode', '--load', CONFIG, '--center', '128,128', '--output', out, model],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=900)
    if not os.path.exists(out):
        raise RuntimeError('slicer could not read this file')
    with open(out, errors='ignore') as fh:
        for line in fh:
            if line.startswith('; filament used [g]'):
                return float(line.split('=')[1].split(',')[0])
    raise RuntimeError('slicer gave no weight')


def main(path):
    ext = path.lower().rsplit('.', 1)[-1]
    with tempfile.TemporaryDirectory() as tmp:
        if ext == '3mf':
            parts = three_mf_to_stls(path, tmp)
            if not parts:
                raise RuntimeError('no printable objects in the 3MF')
        else:
            parts = [path]
        grams = sum(slice_grams(p, tmp) for p in parts)
    note = 'A1 PLA, 0.2 mm, 2 walls, 15% infill, no supports'
    if len(parts) > 1:
        note += ', %d parts' % len(parts)
    return {'grams': round(grams, 2), 'parts': len(parts), 'note': note}


if __name__ == '__main__':
    try:
        print(json.dumps(main(sys.argv[1])))
    except Exception as e:  # one line, no file names
        print(json.dumps({'error': str(e)[:200]}))
        sys.exit(1)
