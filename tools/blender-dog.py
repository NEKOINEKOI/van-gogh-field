# -*- coding: utf-8 -*-
"""
Dog pilot model generator for the van-gogh-field glider.

Run:  "D:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --python tools/blender-dog.py

Builds the seated dog pilot (jacket, harness, collar, head, aviator cap, goggles,
floppy ears) procedurally, exports assets/dog.glb, renders two Cycles previews into
shots/, then re-imports the GLB in a second Blender process to verify node names,
pivots, bounding boxes and the triangle count.

Authoring space: GAME coordinates (metres, origin = seat/hip point, +Y up, dog
faces -Z).  Blender space is Z up with the dog facing +Y, i.e.
    blender(x, y, z) = game(x, -z, y)
so the glTF exporter (+Y up) produces exactly the game-space model.
"""
import bpy, bmesh, sys, os, subprocess
from math import sin, cos, pi, sqrt, radians, acos, exp, copysign
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, 'assets')
SHOTS = os.path.join(ROOT, 'shots')
GLB = os.path.join(ASSETS, 'dog.glb')
BLENDER = bpy.app.binary_path


# --------------------------------------------------------------------------- utils
def V(x, y, z):
    return Vector((x, y, z))


def g2b(v):
    """game -> blender"""
    return Vector((v[0], -v[2], v[1]))


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def centroid(r):
    return sum(r, Vector()) / len(r)


def cr_point(p0, p1, p2, p3, t):
    t2 = t * t
    t3 = t2 * t
    return 0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                  + (3 * p1 - p0 - 3 * p2 + p3) * t3)


def cr_path(pts, n, closed=False):
    P = [Vector(p) for p in pts]
    out = []
    if closed:
        m = len(P)
        for i in range(m):
            for k in range(n):
                out.append(cr_point(P[(i - 1) % m], P[i], P[(i + 1) % m], P[(i + 2) % m], k / n))
    else:
        Q = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
        for i in range(1, len(Q) - 2):
            for k in range(n):
                out.append(cr_point(Q[i - 1], Q[i], Q[i + 1], Q[i + 2], k / n))
        out.append(Q[-2].copy())
    return out


def hermite_table(rows):
    """rows: [(param, a, b, ...)] with increasing param -> f(param) -> [a, b, ...]"""
    xs = [r[0] for r in rows]
    n = len(rows)
    k = len(rows[0])

    def tan(i):
        if i == 0:
            return [(rows[1][j] - rows[0][j]) / (xs[1] - xs[0]) for j in range(1, k)]
        if i == n - 1:
            return [(rows[-1][j] - rows[-2][j]) / (xs[-1] - xs[-2]) for j in range(1, k)]
        return [(rows[i + 1][j] - rows[i - 1][j]) / (xs[i + 1] - xs[i - 1]) for j in range(1, k)]

    T = [tan(i) for i in range(n)]

    def f(x):
        x = min(max(x, xs[0]), xs[-1])
        i = 0
        while i < n - 2 and x > xs[i + 1]:
            i += 1
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        t2 = t * t
        t3 = t2 * t
        h00 = 2 * t3 - 3 * t2 + 1
        h10 = t3 - 2 * t2 + t
        h01 = -2 * t3 + 3 * t2
        h11 = t3 - t2
        return [h00 * rows[i][j] + h10 * h * T[i][j - 1] + h01 * rows[i + 1][j] + h11 * h * T[i + 1][j - 1]
                for j in range(1, k)]
    return f


def loft(rings, pole_start=None, pole_end=None, closed=False):
    """Quad strips between consecutive rings; optional pole fans; closed = torus."""
    n = len(rings[0])
    nr = len(rings)
    verts = [p for r in rings for p in r]
    faces = []
    for i in range(nr - 1):
        for j in range(n):
            a = i * n + j
            b = i * n + (j + 1) % n
            c = (i + 1) * n + (j + 1) % n
            d = (i + 1) * n + j
            faces.append((a, b, c, d))
    if closed:
        i = nr - 1
        for j in range(n):
            a = i * n + j
            b = i * n + (j + 1) % n
            faces.append((a, b, (j + 1) % n, j))
    if pole_start is not None:
        ci = len(verts)
        verts.append(Vector(pole_start))
        for j in range(n):
            faces.append((ci, (j + 1) % n, j))
    if pole_end is not None:
        ci = len(verts)
        verts.append(Vector(pole_end))
        base = (nr - 1) * n
        for j in range(n):
            faces.append((ci, base + j, base + (j + 1) % n))
    return verts, faces


def tube(pts, radius, nseg=8, closed=False, up=None, radii=None):
    n = len(pts)
    rings = []
    for i in range(n):
        if closed:
            t = pts[(i + 1) % n] - pts[i - 1]
        else:
            t = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
        t.normalize()
        ref = up if up is not None else (V(0, 1, 0) if abs(t.y) < 0.9 else V(1, 0, 0))
        a = (ref - t * ref.dot(t)).normalized()
        b = t.cross(a)
        r = radii[i] if radii else radius
        rings.append([pts[i] + (a * cos(2 * pi * k / nseg) + b * sin(2 * pi * k / nseg)) * r
                      for k in range(nseg)])
    return loft(rings, None if closed else centroid(rings[0]), None if closed else centroid(rings[-1]),
                closed=closed)


def revolve(origin, axis, ref, profile, nseg=12):
    """Solid of revolution. profile = [(r, h), ...] with r==0 at both ends."""
    axis = axis.normalized()
    ref = (ref - axis * ref.dot(axis)).normalized()
    ref2 = axis.cross(ref)
    rings = []
    for (r, h) in profile:
        if r < 1e-6:
            continue
        rings.append([origin + axis * h + (ref * cos(2 * pi * j / nseg) + ref2 * sin(2 * pi * j / nseg)) * r
                      for j in range(nseg)])
    return loft(rings, origin + axis * profile[0][1], origin + axis * profile[-1][1])


def ellipsoid(c, rx, ry, rz, NA=18, NR=12, axis='y'):
    rings = []
    for i in range(1, NR):
        th = pi * i / NR
        ring = []
        for j in range(NA):
            ph = 2 * pi * j / NA
            if axis == 'y':
                d = V(sin(th) * cos(ph), cos(th), sin(th) * sin(ph))
            elif axis == 'z':
                d = V(sin(th) * cos(ph), sin(th) * sin(ph), cos(th))
            else:
                d = V(cos(th), sin(th) * cos(ph), sin(th) * sin(ph))
            ring.append(c + V(d.x * rx, d.y * ry, d.z * rz))
        rings.append(ring)
    if axis == 'y':
        top, bot = c + V(0, ry, 0), c - V(0, ry, 0)
    elif axis == 'z':
        top, bot = c + V(0, 0, rz), c - V(0, 0, rz)
    else:
        top, bot = c + V(rx, 0, 0), c - V(rx, 0, 0)
    return loft(rings, top, bot)


def box(center, ax, ay, az, sx, sy, sz):
    """Oriented box. ax/ay/az = unit axes, sx/sy/sz = full sizes."""
    v = []
    for dx in (-1, 1):
        for dy in (-1, 1):
            for dz in (-1, 1):
                v.append(center + ax * (dx * sx / 2) + ay * (dy * sy / 2) + az * (dz * sz / 2))
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return v, f


def stitch(center, tan, sd, nrm, length, width, height):
    """Small chamfered dash (16 tris)."""
    rings = []
    for (inset, h) in ((0.0, -0.5), (0.25, 0.5)):
        rings.append([center + tan * (sx * length / 2 * (1 - inset)) + sd * (sy * width / 2 * (1 - inset))
                      + nrm * (h * height)
                      for (sx, sy) in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
    return loft(rings, centroid(rings[0]), centroid(rings[-1]))


def frame_along(pts, nrms, closed=False):
    n = len(pts)
    out = []
    for i in range(n):
        if closed:
            t = pts[(i + 1) % n] - pts[i - 1]
        else:
            t = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
        t.normalize()
        out.append(t.cross(nrms[i]).normalized())
    return out


SEC = [(-0.5, -0.25), (-0.5, 0.25), (-0.36, 0.5), (0.36, 0.5), (0.5, 0.25), (0.5, -0.25)]


def band(pts, nrms, wdirs, width, thick, scales=None, closed=False, lift=0.0):
    rings = []
    for i, (p, n, w) in enumerate(zip(pts, nrms, wdirs)):
        s = scales[i] if scales else 1.0
        base = p + n * lift
        rings.append([base + w * (u * width * s) + n * (t * thick) for (u, t) in SEC])
    return loft(rings, None if closed else centroid(rings[0]), None if closed else centroid(rings[-1]),
                closed=closed)


def rect_path(w, h, r, n=5):
    """Closed rounded-rectangle outline in 2D."""
    pts = []
    for (cx, cy, a0) in [(w / 2 - r, h / 2 - r, 0.0), (-(w / 2 - r), h / 2 - r, pi / 2),
                         (-(w / 2 - r), -(h / 2 - r), pi), (w / 2 - r, -(h / 2 - r), 3 * pi / 2)]:
        for k in range(n):
            a = a0 + (pi / 2) * k / n
            pts.append((cx + r * cos(a), cy + r * sin(a)))
    return pts


# --------------------------------------------------------------------------- materials
def srgb2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexcol(h):
    h = h.lstrip('#')
    r, g, b = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return (srgb2lin(r), srgb2lin(g), srgb2lin(b), 1.0)


PALETTE = [
    ('jacket', '#eaa01e', 0.78, 0.0),
    ('fur', '#e6bd86', 0.95, 0.0),
    ('cream', '#f0dfbc', 0.90, 0.0),
    ('pale', '#fff2dc', 0.90, 0.0),
    ('cap', '#2f4a44', 0.55, 0.0),
    ('strap', '#3b2a1d', 0.60, 0.0),
    ('leather', '#7a4a26', 0.52, 0.0),
    ('brass', '#e8b24c', 0.30, 0.9),
    ('lens', '#1d3d63', 0.10, 0.6),
    ('black', '#1d1a18', 0.32, 0.0),
]
MATS = {}


def make_materials():
    for name, hexv, rough, metal in PALETTE:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = hexcol(hexv)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = metal
        MATS[name] = m


# --------------------------------------------------------------------------- objects
PIVOT = {}


def link(ob):
    bpy.context.scene.collection.objects.link(ob)


def empty(name, parent, pivot):
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_size = 0.05
    link(ob)
    if parent is not None:
        ob.parent = parent
        ob.location = g2b(Vector(pivot) - PIVOT[parent.name])
    PIVOT[name] = Vector(pivot)
    return ob


def make(name, verts, faces, mats, parent, pivot, smooth=True, sharp=None, face_mats=None):
    if isinstance(mats, str):
        mats = [mats]
    pv = Vector(pivot)
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bv = [bm.verts.new(g2b(Vector(v) - pv)) for v in verts]
    for i, f in enumerate(faces):
        try:
            bf = bm.faces.new([bv[k] for k in f])
        except ValueError:
            continue
        if face_mats is not None:
            bf.material_index = face_mats[i]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(MATS[m])
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if sharp is not None:
        me.set_sharp_from_angle(angle=radians(sharp))
    ob = bpy.data.objects.new(name, me)
    link(ob)
    if parent is not None:
        ob.parent = parent
        ob.location = g2b(pv - PIVOT[parent.name])
    PIVOT[name] = pv
    return ob


def bevel(ob, width, segments=2, angle=40.0):
    m = ob.modifiers.new('Bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = radians(angle)
    w = ob.modifiers.new('WeightedNormal', 'WEIGHTED_NORMAL')
    w.keep_sharp = False
    w.weight = 60
    return ob


def merge(parts):
    """parts: list of (verts, faces) -> combined (verts, faces)"""
    av, af = [], []
    for v, f in parts:
        base = len(av)
        av.extend(v)
        af.extend([tuple(i + base for i in face) for face in f])
    return av, af


# --------------------------------------------------------------------------- torso
TORSO_E = 2.25
TORSO_PROF = hermite_table([
    # y,      rx,    rz,    zc
    (-0.455, 0.030, 0.028, 0.200),
    (-0.435, 0.150, 0.130, 0.200),
    (-0.400, 0.225, 0.192, 0.200),
    (-0.340, 0.268, 0.228, 0.200),
    (-0.230, 0.286, 0.241, 0.200),
    (-0.090, 0.290, 0.245, 0.200),
    (0.050, 0.283, 0.240, 0.196),
    (0.170, 0.264, 0.226, 0.188),
    (0.260, 0.230, 0.198, 0.178),
    (0.330, 0.170, 0.150, 0.166),
    (0.380, 0.100, 0.092, 0.156),
    (0.402, 0.030, 0.028, 0.150),
])


def torso_pt(y, a):
    rx, rz, zc = TORSO_PROF(y)
    c, s = cos(a), sin(a)
    e = 2.0 / TORSO_E
    return V(rx * copysign(abs(c) ** e, c), y, zc + rz * copysign(abs(s) ** e, s))


def torso_n(y, a):
    e = 1e-3
    p = torso_pt(y, a)
    du = torso_pt(y + e, a) - torso_pt(y - e, a)
    dv = torso_pt(y, a + e) - torso_pt(y, a - e)
    n = du.cross(dv).normalized()
    if n.dot(p - V(0, y, TORSO_PROF(y)[2])) < 0:
        n = -n
    return n


def torso_a_for_x(y, x, back=True):
    rx = TORSO_PROF(y)[0]
    c = min(1.0, (abs(x) / rx) ** (TORSO_E / 2.0))
    ang = acos(c)
    if x < 0:
        ang = pi - ang
    return ang if back else -ang


def build_torso(torso):
    P = V(0, 0, 0)

    # ---- jacket body
    NY, NA = 36, 48
    y0, y1 = -0.452, 0.398
    rings = []
    for i in range(NY):
        t = (i + 0.5) / NY
        y = y0 + (y1 - y0) * (0.5 - 0.5 * cos(pi * t))
        rings.append([torso_pt(y, 2 * pi * j / NA) for j in range(NA)])
    v, f = loft(rings, V(0, y0 - 0.004, 0.2), V(0, y1 + 0.004, 0.15))
    make('jacket', v, f, 'jacket', torso, P)

    # ---- hem band
    pts = [torso_pt(-0.275, 2 * pi * j / 64) for j in range(64)]
    nrm = [torso_n(-0.275, 2 * pi * j / 64) for j in range(64)]
    wd = frame_along(pts, nrm, closed=True)
    v, f = band(pts, nrm, wd, 0.076, 0.028, closed=True, lift=0.004)
    make('hem', v, f, 'leather', torso, P)

    # ---- fluffy collar ruff (11 lobes, back higher than front)
    NA2, NB, lobes = 88, 14, 11
    rings = []
    for i in range(NA2):
        a = 2 * pi * i / NA2
        c = V(sin(a) * 0.166, 0.36 + cos(a) * 0.03, 0.14 + cos(a) * 0.158)
        rad = V(sin(a), 0, cos(a)).normalized()
        r = 0.084 + 0.017 * cos(lobes * a)
        bulge = 0.010 * cos(lobes * a)
        rings.append([c + rad * (bulge + r * cos(2 * pi * j / NB)) + V(0, 1, 0) * (r * 0.92 * sin(2 * pi * j / NB))
                      for j in range(NB)])
    v, f = loft(rings, closed=True)
    make('collar', v, f, 'pale', torso, P)

    # ---- arms, cuffs, paws
    for s, tag in ((-1, 'L'), (1, 'R')):
        ctrl = [V(s * 0.180, 0.220, 0.185), V(s * 0.228, 0.185, 0.130),
                V(s * 0.212, 0.085, -0.035), V(s * 0.088, 0.232, -0.212)]
        path = cr_path(ctrl, 9)
        n = len(path)
        frames = []
        for i, p in enumerate(path):
            tan = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
            a = (V(1, 0, 0) - tan * tan.x).normalized()
            b = tan.cross(a)
            frames.append((a, b))
        rings = []
        for i, p in enumerate(path):
            r = lerp(0.090, 0.068, smoothstep(0.0, 1.0, i / (n - 1)))
            a, b = frames[i]
            rings.append([p + (a * cos(2 * pi * j / 22) + b * sin(2 * pi * j / 22)) * r for j in range(22)])
        v, f = loft(rings, path[0], path[-1])
        make('arm' + tag, v, f, 'jacket', torso, P)

        # leather cuff
        crings = []
        for k, (tt, dr) in enumerate([(0.80, -0.006), (0.83, 0.011), (0.88, 0.015), (0.93, 0.015), (0.96, 0.010),
                                      (0.985, -0.006)]):
            i = min(n - 1, int(round(tt * (n - 1))))
            p = path[i]
            a, b = frames[i]
            r = lerp(0.090, 0.068, smoothstep(0.0, 1.0, i / (n - 1))) + dr
            crings.append([p + (a * cos(2 * pi * j / 22) + b * sin(2 * pi * j / 22)) * r for j in range(22)])
        v, f = loft(crings, centroid(crings[0]), centroid(crings[-1]))
        make('cuff' + tag, v, f, 'leather', torso, P)

        # paw + four toes
        pc = V(s * 0.068, 0.248, -0.243)
        parts = [ellipsoid(pc, 0.062, 0.046, 0.066, 20, 12, 'y')]
        for dx in (-0.042, -0.014, 0.014, 0.042):
            parts.append(ellipsoid(V(s * (0.068 + dx), 0.243, -0.293), 0.021, 0.021, 0.027, 12, 8, 'y'))
        v, f = merge(parts)
        make('paw' + tag, v, f, 'pale', torso, P)

    # ---- harness: two vertical back straps + one chest loop
    parts = []
    for s in (1, -1):
        pts, nrm = [], []
        for k in range(22):
            y = lerp(0.31, -0.25, k / 21)
            a = torso_a_for_x(y, s * 0.105, back=True)
            pts.append(torso_pt(y, a))
            nrm.append(torso_n(y, a))
        wd = frame_along(pts, nrm)
        parts.append(band(pts, nrm, wd, 0.044, 0.010, lift=0.006))
    pts = [torso_pt(0.03, 2 * pi * j / 64) for j in range(64)]
    nrm = [torso_n(0.03, 2 * pi * j / 64) for j in range(64)]
    wd = frame_along(pts, nrm, closed=True)
    parts.append(band(pts, nrm, wd, 0.048, 0.010, closed=True, lift=0.013))
    v, f = merge(parts)
    make('harness', v, f, 'strap', torso, P)

    # ---- brass buckle on the back + rivets where the straps cross
    yb = 0.03
    pb = torso_pt(yb, pi / 2)
    nb = torso_n(yb, pi / 2)
    right = V(1, 0, 0)
    up = nb.cross(right).normalized()
    if up.y < 0:
        up = -up
    c = pb + nb * 0.026
    outline = rect_path(0.094, 0.072, 0.016, 5)
    frame_pts = [c + right * x + up * y for (x, y) in outline]
    parts = [tube(frame_pts, 0.0085, 8, closed=True, up=nb)]
    parts.append(tube([c + right * (-0.047) + nb * 0.004, c + nb * 0.007, c + right * 0.047 + nb * 0.004],
                      0.0055, 6, up=up))
    for s in (1, -1):
        pr = torso_pt(yb, torso_a_for_x(yb, s * 0.105, back=True))
        nr = torso_n(yb, torso_a_for_x(yb, s * 0.105, back=True))
        parts.append(revolve(pr + nr * 0.016, nr, up,
                             [(0, 0.010), (0.008, 0.008), (0.014, 0.003), (0.015, -0.004), (0, -0.004)], 10))
    v, f = merge(parts)
    make('buckle', v, f, 'brass', torso, P, sharp=50)

    # ---- front placket, buttons, lapels
    pts, nrm = [], []
    for k in range(20):
        y = lerp(0.27, -0.25, k / 19)
        pts.append(torso_pt(y, -pi / 2))
        nrm.append(torso_n(y, -pi / 2))
    wd = frame_along(pts, nrm)
    v, f = band(pts, nrm, wd, 0.052, 0.012, lift=0.005)
    make('placket', v, f, 'leather', torso, P)

    parts = []
    for y in (0.215, 0.105, -0.115):
        p = torso_pt(y, -pi / 2)
        n = torso_n(y, -pi / 2)
        parts.append(revolve(p + n * 0.012, n, V(1, 0, 0),
                             [(0, 0.011), (0.012, 0.010), (0.020, 0.006), (0.021, -0.002), (0, -0.002)], 12))
    v, f = merge(parts)
    ob = make('buttons', v, f, 'brass', torso, P, sharp=50)
    bevel(ob, 0.0018, 2, 40)

    for s in (1, -1):
        pts, nrm = [], []
        for k in range(12):
            t = k / 11
            y = lerp(0.31, 0.085, t)
            a = -pi / 2 + s * lerp(0.50, 0.075, t)
            pts.append(torso_pt(y, a))
            nrm.append(torso_n(y, a))
        wd = frame_along(pts, nrm)
        v, f = band(pts, nrm, wd, 0.095, 0.012, scales=[lerp(1.0, 0.18, k / 11) for k in range(12)], lift=0.010)
        make('lapel' + ('R' if s > 0 else 'L'), v, f, 'leather', torso, P)


# --------------------------------------------------------------------------- head
HEAD = V(0, 0.6, 0.1)
SK_C = V(0, 0.06, 0.0)
SK_R = (0.285, 0.26, 0.275)


def _bump(d, dirv, w):
    return exp(-(1.0 - d.dot(dirv.normalized())) / w)


def skull_r(d):
    a, b, c = SK_R
    base = 1.0 / sqrt((d.x / a) ** 2 + (d.y / b) ** 2 + (d.z / c) ** 2)
    k = 1.0
    for s in (1, -1):
        k += 0.055 * _bump(d, V(s * 0.80, -0.42, -0.42), 0.10)   # cheeks
        k += 0.030 * _bump(d, V(s * 0.40, 0.34, -0.85), 0.05)    # brow
    k -= 0.05 * max(0.0, d.y) ** 2
    k -= 0.06 * max(0.0, -d.y) ** 2
    return base * k


def skull_pt(d, off=0.0):
    d = d.normalized()
    return SK_C + d * (skull_r(d) + off)


def head_ray(o, d, off=0.0, iters=44):
    d = d.normalized()
    lo, hi = 0.0, 1.5
    for _ in range(iters):
        mid = 0.5 * (lo + hi)
        p = o + d * mid
        r = (p - SK_C).length
        if r - (skull_r((p - SK_C).normalized()) + off) < 0:
            lo = mid
        else:
            hi = mid
    return o + d * (0.5 * (lo + hi))


def head_normal(p):
    d = (p - SK_C).normalized()
    a = d.cross(V(0, 1, 0))
    if a.length < 1e-4:
        a = d.cross(V(1, 0, 0))
    a.normalize()
    b = d.cross(a).normalized()
    e = 0.02
    p0 = skull_pt(d)
    n = (skull_pt(d + a * e) - p0).cross(skull_pt(d + b * e) - p0).normalized()
    if n.dot(d) < 0:
        n = -n
    return n


def H(v):
    return Vector(v) + HEAD


MUZ = hermite_table([
    # u=-z,   cy,     rx,    ry,    e
    (0.020, -0.035, 0.090, 0.080, 2.2),
    (0.100, -0.032, 0.142, 0.116, 2.4),
    (0.190, -0.027, 0.152, 0.123, 2.5),
    (0.270, -0.018, 0.146, 0.114, 2.5),
    (0.330, -0.008, 0.122, 0.094, 2.4),
    (0.362, 0.000, 0.085, 0.066, 2.2),
    (0.378, 0.003, 0.020, 0.020, 2.0),
])


def muzzle_pt(z, a):
    cy, rx, ry, e = MUZ(-z)
    c, s = cos(a), sin(a)
    k = 2.0 / e
    return V(rx * copysign(abs(c) ** k, c), cy + ry * copysign(abs(s) ** k, s), z)


NOSE_C = V(0, 0.022, -0.362)


def nose_pt(d):
    r = 1.0 / sqrt((d.x / 0.056) ** 2 + (d.y / 0.046) ** 2 + (d.z / 0.050) ** 2)
    p = d * r
    p.x *= 1.0 - 0.36 * max(0.0, -d.y) ** 1.2
    return NOSE_C + p


CAP_C = V(0, 0.08, 0.02)
CAP_TILT = 0.38
CAP_N = V(0, cos(CAP_TILT), sin(CAP_TILT))
CAP_U = V(1, 0, 0)
CAP_V = CAP_N.cross(CAP_U)          # forward (and slightly up)
CAP_OFF = 0.016


def cap_dir(phi, h):
    return CAP_N * cos(h) + (CAP_U * cos(phi) + CAP_V * sin(phi)) * sin(h)


# goggle strap plane: through the goggles (front) and the clasp (back)
STRAP_F = V(0, 0.265, -0.20)
STRAP_B = V(0, 0.09, 0.31)
STRAP_N = V(1, 0, 0).cross(STRAP_F - STRAP_B).normalized()
if STRAP_N.y < 0:
    STRAP_N = -STRAP_N
STRAP_U = V(1, 0, 0)
STRAP_W = STRAP_N.cross(STRAP_U).normalized()      # forward
STRAP_O = SK_C - STRAP_N * (SK_C - STRAP_F).dot(STRAP_N)


def strap_pt(phi, off=0.0):
    d = STRAP_U * cos(phi) + STRAP_W * sin(phi)
    return head_ray(STRAP_O, d, off)


def build_head(head):
    # ---- skull
    NR, NA = 30, 44
    rings = []
    for i in range(1, NR):
        th = pi * i / NR
        rings.append([H(skull_pt(V(sin(th) * cos(2 * pi * j / NA), cos(th), sin(th) * sin(2 * pi * j / NA))))
                      for j in range(NA)])
    v, f = loft(rings, H(skull_pt(V(0, 1, 0))), H(skull_pt(V(0, -1, 0))))
    make('skull', v, f, 'fur', head, HEAD)

    # ---- muzzle
    NA, NZ = 32, 22
    rings = []
    for i in range(NZ):
        z = -lerp(0.020, 0.378, (i + 0.5) / NZ)
        rings.append([H(muzzle_pt(z, 2 * pi * j / NA)) for j in range(NA)])
    v, f = loft(rings, H(V(0, -0.035, 0.0)), H(V(0, 0.003, -0.381)))
    make('muzzle', v, f, 'cream', head, HEAD)

    # ---- mouth line
    parts = []
    for s in (1, -1):
        path = []
        for k in range(13):
            t = k / 12
            z = -lerp(0.366, 0.235, t)
            a = lerp(-pi / 2, radians(-20), t ** 0.75)
            if s < 0:
                a = pi - a
            path.append(H(muzzle_pt(z, a)))
        parts.append(tube(path, 0.0055, 6, up=V(0, 1, 0)))
    v, f = merge(parts)
    make('mouth', v, f, 'black', head, HEAD)

    # ---- nose
    NR, NA = 12, 20
    rings = []
    for i in range(1, NR):
        th = pi * i / NR
        rings.append([H(nose_pt(V(sin(th) * cos(2 * pi * j / NA), sin(th) * sin(2 * pi * j / NA), cos(th))))
                      for j in range(NA)])
    v, f = loft(rings, H(nose_pt(V(0, 0, -1))), H(nose_pt(V(0, 0, 1))))
    make('nose', v, f, 'black', head, HEAD)

    # ---- eyes + glints
    parts, fm = [], []
    for s in (1, -1):
        d = V(s * 0.105, 0.04, -0.235).normalized()
        ps = skull_pt(d)
        ec = ps - d * 0.012
        v, f = ellipsoid(H(ec), 0.041, 0.046, 0.036, 18, 12, 'z')
        parts.append((v, f))
        fm += [0] * len(f)
        gc = ec + d * 0.031 + V(0, 0.017, 0) - V(s * 0.012, 0, 0)
        v, f = ellipsoid(H(gc), 0.0115, 0.0115, 0.0115, 10, 6, 'y')
        parts.append((v, f))
        fm += [1] * len(f)
    v, f = merge(parts)
    make('eyes', v, f, ['black', 'pale'], head, HEAD, face_mats=fm)

    # ---- aviator cap: dome + rolled rim
    NP, NH = 48, 18
    rings = [[H(head_ray(CAP_C, cap_dir(2 * pi * j / NP, 0.0), -0.030)) for j in range(NP)]]
    for k in range(NH):
        h = (pi / 2) * k / NH
        rings.append([H(head_ray(CAP_C, cap_dir(2 * pi * j / NP, h), CAP_OFF)) for j in range(NP)])
    v, f = loft(rings, H(CAP_C), H(head_ray(CAP_C, CAP_N, CAP_OFF)))
    rim = [H(head_ray(CAP_C, cap_dir(2 * pi * j / NP, 0.0), 0.008)) for j in range(NP)]
    rv, rf = tube(rim, 0.019, 8, closed=True, up=CAP_N)
    base = len(v)
    v = v + rv
    f = f + [tuple(i + base for i in face) for face in rf]
    make('cap', v, f, ['cap', 'leather'], head, HEAD, face_mats=[0] * len(f[:len(f) - len(rf)]) + [1] * len(rf))

    # ---- ear flaps
    FLAP = hermite_table([
        # y,     cx,    cz,    rx,    rz      (ascending y)
        (-0.160, 0.283, 0.045, 0.008, 0.040),
        (-0.140, 0.286, 0.045, 0.022, 0.095),
        (-0.080, 0.293, 0.045, 0.040, 0.135),
        (0.000, 0.297, 0.045, 0.046, 0.145),
        (0.100, 0.283, 0.038, 0.040, 0.125),
        (0.165, 0.250, 0.030, 0.020, 0.060),
    ])
    for s, tag in ((-1, 'L'), (1, 'R')):
        parts = []
        for (gx, gz, shift, mi) in ((0.0, 0.0, 0.0, 0), (-0.005, 0.013, -0.013, 1)):
            rings = []
            for i in range(18):
                y = lerp(0.165, -0.160, i / 17)
                cx, cz, rx, rz = FLAP(y)
                rings.append([H(V(s * (cx + shift + (rx + gx) * cos(2 * pi * j / 22)),
                                   y, cz + (rz + gz) * sin(2 * pi * j / 22))) for j in range(22)])
            v, f = loft(rings, H(V(s * 0.250, 0.178, 0.030)), H(V(s * 0.283, -0.170, 0.045)))
            parts.append((v, f))
        # brass snap on the flap
        parts.append(revolve(H(V(s * 0.340, 0.03, 0.045)), V(s, 0, 0), V(0, 1, 0),
                             [(0, 0.009), (0.008, 0.007), (0.015, 0.002), (0.016, -0.006), (0, -0.006)], 10))
        v, f = merge(parts)
        make('earFlap' + tag, v, f, ['cap', 'leather', 'brass'], head, HEAD,
             face_mats=[0] * len(parts[0][1]) + [1] * len(parts[1][1]) + [2] * len(parts[2][1]))

    # ---- crown seams + stitches
    parts = []
    sparts = []
    for (plane_v, th0, th1, rad, side, spacing) in ((CAP_V, 0.10, pi - 0.10, 0.0105, 0.021, 0.058),
                                                    (CAP_U, 0.14, pi / 2 - 0.10, 0.0075, 0.017, 0.068),
                                                    (-CAP_U, 0.14, pi / 2 - 0.10, 0.0075, 0.017, 0.068)):
        path = []
        N = 30
        for k in range(N + 1):
            th = lerp(th0, th1, k / N)
            d = plane_v * cos(th) + CAP_N * sin(th)
            path.append(H(head_ray(CAP_C, d, CAP_OFF + 0.002)))
        parts.append(tube(path, rad, 8, up=CAP_U.cross(plane_v).normalized()))
        # stitches: dashes running along the seam on both sides
        acc = 0.0
        nxt = spacing * 0.5
        for k in range(N):
            seg = (path[k + 1] - path[k]).length
            if acc + seg < nxt:
                acc += seg
                continue
            acc += seg
            nxt = acc + spacing
            p = (path[k] + path[k + 1]) * 0.5
            tan = (path[k + 1] - path[k]).normalized()
            nrm = head_normal(p - HEAD)
            sd = tan.cross(nrm).normalized()
            for sg in (1, -1):
                c = p + sd * (sg * side) + nrm * 0.004
                sparts.append(stitch(c, tan, sd, nrm, 0.026, 0.009, 0.008))
    v, f = merge(parts + sparts)
    nseam = len(parts[0][1]) + len(parts[1][1]) + len(parts[2][1])
    ob = make('seam', v, f, ['leather', 'pale'], head, HEAD, sharp=50,
              face_mats=[0] * nseam + [1] * (len(f) - nseam))
    bevel(ob, 0.0016, 1, 60)

    # ---- goggle strap + brass clasp at the back
    NS = 72
    pts = [H(strap_pt(2 * pi * j / NS, CAP_OFF + 0.006)) for j in range(NS)]
    nrm = [head_normal(p - HEAD) for p in pts]
    wdir = [((STRAP_N - n * STRAP_N.dot(n)).normalized()) for n in nrm]
    v, f = band(pts, nrm, wdir, 0.042, 0.010, closed=True, lift=0.0)
    make('goggleStrap', v, f, 'leather', head, HEAD)

    pb = H(strap_pt(-pi / 2, CAP_OFF + 0.016))
    nb = head_normal(pb - HEAD)
    tdir = V(1, 0, 0)
    udir = nb.cross(tdir).normalized()
    if udir.y < 0:
        udir = -udir
    outline = rect_path(0.074, 0.058, 0.013, 5)
    c = pb + nb * 0.006
    parts = [tube([c + tdir * x + udir * y for (x, y) in outline], 0.0075, 8, closed=True, up=nb)]
    parts.append(tube([c + udir * (-0.029) + nb * 0.003, c + nb * 0.006, c + udir * 0.029 + nb * 0.003],
                      0.005, 6, up=tdir))
    for sg in (1, -1):
        parts.append(revolve(pb + tdir * (sg * 0.062) + nb * 0.006, nb, udir,
                             [(0, 0.008), (0.007, 0.006), (0.012, 0.002), (0.013, -0.005), (0, -0.005)], 10))
    v, f = merge(parts)
    make('clasp', v, f, 'brass', head, HEAD, sharp=50)

    # ---- goggles
    gpos, gnrm = [], []
    for s in (1, -1):
        lo, hi = (0.0, pi / 2) if s > 0 else (pi / 2, pi)
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            if abs(strap_pt(mid, CAP_OFF).x) < 0.105:
                if s > 0:
                    hi = mid
                else:
                    lo = mid
            else:
                if s > 0:
                    lo = mid
                else:
                    hi = mid
        p = strap_pt(0.5 * (lo + hi), CAP_OFF)
        gpos.append(H(p))
        gnrm.append(head_normal(p))
    parts, fm = [], []

    def add_goggle(p, n, part, mat):
        v, f = part
        parts.append((v, f))
        fm.extend([mat] * len(f))

    for idx in (0, 1):
        p, n = gpos[idx], gnrm[idx]
        up = ((STRAP_N - n * STRAP_N.dot(n)).normalized())
        right = n.cross(up).normalized()
        if right.x < 0:
            right = -right
        # leather cushion
        prof = [(0.0, -0.012), (0.070, -0.012), (0.086, -0.002), (0.088, 0.012), (0.082, 0.024),
                (0.070, 0.026), (0.0, 0.026)]
        rings = []
        for (r, h) in prof:
            if r < 1e-6:
                continue
            rings.append([p + n * h + (right * (1.08 * cos(2 * pi * j / 28)) + up * (0.95 * sin(2 * pi * j / 28))) * r
                          for j in range(28)])
        add_goggle(p, n, loft(rings, p + n * prof[0][1], p + n * prof[-1][1]), 0)
        # brass rim
        rim = []
        for j in range(28):
            a = 2 * pi * j / 28
            rim.append(p + n * 0.027 + (right * (1.08 * cos(a)) + up * (0.95 * sin(a))) * 0.073)
        rv, rf = tube(rim, 0.0135, 10, closed=True, up=n)
        add_goggle(p, n, (rv, rf), 1)
        # lens (domed disc)
        rings = []
        for k in range(1, 6):
            r = 0.066 * k / 5
            h = 0.028 + 0.013 * (1 - (r / 0.066) ** 2)
            rings.append([p + n * h + (right * (1.08 * cos(2 * pi * j / 28)) + up * (0.95 * sin(2 * pi * j / 28))) * r
                          for j in range(28)])
        add_goggle(p, n, loft(rings, p + n * 0.041, p + n * 0.020), 2)
    # bridge
    a0 = gpos[0] + (gpos[1] - gpos[0]).normalized() * 0.076 + gnrm[0] * 0.027
    a1 = gpos[1] + (gpos[0] - gpos[1]).normalized() * 0.076 + gnrm[1] * 0.027
    mid = (a0 + a1) * 0.5 + (gnrm[0] + gnrm[1]).normalized() * 0.014
    bv, bf = tube(cr_path([a0, mid, a1], 5), 0.0085, 8, up=(gnrm[0] + gnrm[1]).normalized())
    parts.append((bv, bf))
    fm.extend([1] * len(bf))
    v, f = merge(parts)
    make('goggles', v, f, ['leather', 'brass', 'lens'], head, HEAD, face_mats=fm)


# --------------------------------------------------------------------------- ears
EAR_PATH = [(0.0, 0.035, 0.0), (0.030, -0.06, 0.004), (0.066, -0.17, 0.016), (0.094, -0.29, 0.034),
            (0.104, -0.39, 0.052), (0.098, -0.455, 0.064)]
EAR_W = hermite_table([(0.0, 0.048), (0.2, 0.100), (0.5, 0.142), (0.78, 0.138), (0.93, 0.098), (1.0, 0.045)])
EAR_T = hermite_table([(0.0, 0.030), (0.25, 0.045), (0.6, 0.048), (0.85, 0.038), (1.0, 0.020)])


def build_ear(parent, s, name):
    pv = HEAD + V(s * 0.26, 0.03, 0.05)
    path = cr_path([V(s * x, y, z) for (x, y, z) in EAR_PATH], 6)
    n = len(path)
    o = V(s * 0.86, 0, 0.50).normalized()
    NA = 24
    rings = []
    for i, p in enumerate(path):
        t = i / (n - 1)
        tan = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        oo = (o - tan * o.dot(tan)).normalized()
        w = tan.cross(oo).normalized()
        hw, ht = EAR_W(t)[0], EAR_T(t)[0]
        rings.append([p + w * (hw * cos(2 * pi * j / NA)) + oo * (ht * sin(2 * pi * j / NA)) for j in range(NA)])
    tip = path[-1] + (path[-1] - path[-2]).normalized() * 0.022
    v, f = loft(rings, path[0], tip)
    fm = []
    for i in range(n - 1):
        for j in range(NA):
            fm.append(1 if sin(2 * pi * (j + 0.5) / NA) < -0.25 else 0)
    fm += [0] * NA + [0] * NA
    make(name, [p + pv for p in v], f, ['cream', 'pale'], parent, pv, face_mats=fm)


# --------------------------------------------------------------------------- build / export
def build_all():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    make_materials()
    root = empty('dog', None, V(0, 0, 0))
    torso = empty('torso', root, V(0, 0, 0))
    head = empty('head', root, HEAD)
    earL = empty('earL', head, HEAD + V(-0.26, 0.03, 0.05))
    earR = empty('earR', head, HEAD + V(0.26, 0.03, 0.05))
    build_torso(torso)
    build_head(head)
    build_ear(earL, -1, 'earLMesh')
    build_ear(earR, 1, 'earRMesh')
    total = 0
    for ob in bpy.data.objects:
        if ob.type == 'MESH':
            me = ob.data
            me.calc_loop_triangles()
            t = len(me.loop_triangles)
            total += t
            print('TRIS %-14s %6d' % (ob.name, t))
    print('TRIS TOTAL %d' % total)


def export_glb():
    os.makedirs(ASSETS, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', export_yup=True, export_apply=True,
                              export_cameras=False, export_lights=False, export_animations=False,
                              use_selection=False)
    print('EXPORTED %s (%d bytes)' % (GLB, os.path.getsize(GLB)))


# --------------------------------------------------------------------------- preview renders
def render_previews():
    os.makedirs(SHOTS, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    sc.render.resolution_x = 900
    sc.render.resolution_y = 900
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.view_settings.view_transform = 'Standard'
    sc.render.threads_mode = 'AUTO'

    world = bpy.data.worlds.new('sky')
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    mix = nt.nodes.new('ShaderNodeMixShader')
    lp = nt.nodes.new('ShaderNodeLightPath')
    bg_cam = nt.nodes.new('ShaderNodeBackground')
    bg_cam.inputs[0].default_value = (0.52, 0.74, 0.95, 1.0)
    bg_cam.inputs[1].default_value = 1.0
    bg_light = nt.nodes.new('ShaderNodeBackground')
    bg_light.inputs[0].default_value = (0.80, 0.88, 1.0, 1.0)
    bg_light.inputs[1].default_value = 0.55
    nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs[0])
    nt.links.new(bg_light.outputs[0], mix.inputs[1])
    nt.links.new(bg_cam.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])

    cam_data = bpy.data.cameras.new('PreviewCam')
    cam_data.lens = 58
    cam_data.sensor_width = 36
    cam = bpy.data.objects.new('PreviewCam', cam_data)
    link(cam)
    sc.camera = cam

    sun_data = bpy.data.lights.new('PreviewSun', 'SUN')
    sun_data.energy = 1.9
    sun_data.angle = radians(6)
    sun = bpy.data.objects.new('PreviewSun', sun_data)
    link(sun)

    def shot(name, cam_loc, target, sun_loc):
        cam.location = cam_loc
        cam.rotation_euler = (Vector(target) - Vector(cam_loc)).to_track_quat('-Z', 'Y').to_euler()
        sun.rotation_euler = (Vector(target) - Vector(sun_loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(SHOTS, name)
        bpy.ops.render.render(write_still=True)
        print('RENDERED %s' % sc.render.filepath)

    # chase view: behind (-Y in blender) and above
    shot('dog-preview-back.png', (0.0, -3.2, 1.3), (0.0, -0.30, 0.36), (-2.2, -2.6, 3.6))
    # front, slightly to one side, about head height
    shot('dog-preview-front.png', (1.05, 2.75, 0.80), (0.0, -0.12, 0.40), (2.4, 2.6, 3.4))
    if '--extra' in sys.argv:
        shot('_dog-side.png', (3.0, -0.2, 0.75), (0.0, -0.15, 0.35), (2.5, 1.5, 3.2))
        shot('_dog-top.png', (0.0, -0.9, 3.0), (0.0, -0.2, 0.3), (-1.5, -2.0, 3.5))


# --------------------------------------------------------------------------- verify
def verify():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB)
    bpy.context.view_layer.update()

    def g(v):
        return (round(v[0], 4), round(v[2], 4), round(-v[1], 4))

    total = 0
    print('--- GLB VERIFY %s' % GLB)

    def walk(ob, depth):
        nonlocal total
        w = ob.matrix_world.translation
        line = '%s%-14s %-6s pivot(game)=%s' % ('  ' * depth, ob.name, ob.type, g(w))
        if ob.type == 'MESH':
            me = ob.data
            me.calc_loop_triangles()
            tris = len(me.loop_triangles)
            total += tris
            cs = [ob.matrix_world @ v.co for v in me.vertices]
            mn = Vector((min(c.x for c in cs), min(c.y for c in cs), min(c.z for c in cs)))
            mx = Vector((max(c.x for c in cs), max(c.y for c in cs), max(c.z for c in cs)))
            gmn = (round(mn.x, 3), round(mn.z, 3), round(-mx.y, 3))
            gmx = (round(mx.x, 3), round(mx.z, 3), round(-mn.y, 3))
            line += ' tris=%d bbox(game)=%s..%s' % (tris, gmn, gmx)
        print(line)
        for ch in sorted(ob.children, key=lambda o: o.name):
            walk(ch, depth + 1)

    for ob in sorted([o for o in bpy.data.objects if o.parent is None], key=lambda o: o.name):
        walk(ob, 0)
    print('GLB TRIANGLES TOTAL %d' % total)
    print('GLB MATERIALS %s' % sorted(m.name for m in bpy.data.materials))


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if '--verify' in argv:
        verify()
        return
    build_all()
    export_glb()
    if '--no-render' not in argv:
        render_previews()
    if '--no-verify' not in argv:
        subprocess.run([BLENDER, '-b', '--python', os.path.abspath(__file__), '--', '--verify'])


main()
