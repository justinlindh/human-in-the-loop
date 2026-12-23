"""The office's soft furniture: rounded boards, stuffed cushions, broad leaves and bent tubes, and the
pieces built from them that several models share. Conventions are kit.py's: a name prefix p, a
placement x, y, z, rz, and a returned list of static parts to join. Screens and LEDs are separate
named objects and are not returned."""
import math
import random
import numpy as np
import bpy
import bmesh
from mathutils import Vector
import common
from common import mat, _finish, cyl, lathe, plane, place, torus, uvsphere
from sculpt import Field, V, ellipsoid, rbox, rot, smax, tube

GREENS = ['leaf', 'leaf_dark', 'leaf', 'leaf_light']


# ---- shapes -----------------------------------------------------------------------------------

def crisp(o, angle=35):
    """Hard edges wherever two faces meet at more than angle degrees. Without a bevel, faces shade into
    each other round their shared corners, and a broad flat one looks smudged."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle() > math.radians(angle):
            e.smooth = False
    bm.to_mesh(o.data)
    bm.free()
    return o


def box(name, size, loc, material, bevel=0.02, segments=2, rot=(0, 0, 0)):
    o = common.box(name, size, loc, material, bevel=bevel, segments=segments, rot=rot)
    return o if bevel else crisp(o)


def slab(name, w, d, t, r, loc, material, bevel=0.01, segments=1, n=3, rot=(0, 0, 0)):
    """A board with rounded corners: w by d in plan, t thick, centred on loc. n is steps per corner."""
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, -t / 2)) for x, y in pts]
    hi = [bm.verts.new((x, y, t / 2)) for x, y in pts]
    bm.faces.new(list(reversed(lo)))
    bm.faces.new(hi)
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    if not bevel:
        # Without a bevel the rim is a hard edge, or the flat faces would shade as if they bulged.
        for e in bm.edges:
            if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6:
                e.smooth = False
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler = loc, rot
    for s in bpy.context.selected_objects:
        s.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    return _finish(o, name, material, bevel, segments)


def front(name, w, h, t, r, x, y, z, material, bevel=0.0, n=2, segments=1):
    """A rounded panel facing the viewer, its middle at depth y."""
    return slab(name, w, h, t, r, (x, y, z), material, bevel=bevel, segments=segments, n=n, rot=(math.pi / 2, 0, 0))


def pad(name, c, half, material, tris, n=3.4, puff=0.0, r=None, voxel=0.006):
    """A stuffed cushion: a boxy ellipsoid, its broad faces swollen by puff."""
    m = max(half) + 0.05
    F = Field(tuple(v - m for v in c), tuple(v + m for v in c), voxel)
    F.add(ellipsoid(c, half, r, n))
    if puff:
        F.add(ellipsoid(c, tuple(h * (1 + puff if h == min(half) else 0.8) for h in half), r, 2.2), 0.02)
    return F.mesh(name, tris, mat(material), soft=1.6)


def leaf(name, base, yaw, pitch, L, W, droop, material, stations=4, cup=0.25, t=0.004):
    """A broad leaf: a curved, creased blade with a top and an underside, growing from base."""
    out, up = Vector((math.cos(yaw), math.sin(yaw), 0)), Vector((0, 0, 1))
    side = Vector((-math.sin(yaw), math.cos(yaw), 0))
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rows, p = [], Vector(base)
    for i in range(stations + 1):
        u = i / stations
        a = pitch - droop * u
        fwd = out * math.cos(a) + up * math.sin(a)
        nrm = up * math.cos(a) - out * math.sin(a)
        w = W * math.sin(math.pi * min(1, u ** 0.8 * 0.93 + 0.04)) ** 0.62 * 0.5
        rows.append((p.copy(), nrm, max(w, 0.0015)))
        p = p + fwd * (L / stations)

    def sheet(sgn):
        return [[bm.verts.new(q + side * (s * w) + nrm * (abs(s) * w * cup + sgn * t / 2 * (1 - 0.6 * abs(s)))) for s in (-1, 0, 1)] for q, nrm, w in rows]
    T, B = sheet(1), sheet(-1)
    for i in range(stations):
        for j in range(2):
            bm.faces.new((T[i][j], T[i + 1][j], T[i + 1][j + 1], T[i][j + 1]))
            bm.faces.new((B[i][j], B[i][j + 1], B[i + 1][j + 1], B[i + 1][j]))
    bm.normal_update()
    if T[2][1].normal.dot(rows[2][1]) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(material))
    me.shade_smooth()
    return o


def pipe(name, pts, radii, material, tris, k=0.012, voxel=0.004):
    """A bent tube through pts, its joints blended."""
    P = np.array(pts, dtype=np.float32)
    m = max(radii) + 0.03
    F = Field(tuple(P.min(0) - m), tuple(P.max(0) + m), voxel)
    F.add(tube(pts, radii, k))
    return F.mesh(name, tris, mat(material))


def squash(parts, kx, ky, kz):
    for o in parts:
        o.location = (o.location[0] * kx, o.location[1] * ky, o.location[2] * kz)
        for v in o.data.vertices:
            v.co = (v.co[0] * kx, v.co[1] * ky, v.co[2] * kz)
    return parts


def settle(parts, x, y, z, rz=0):
    for o in parts:
        o.location.z += z
    return place(parts, x, y, rz)


# ---- desks and boards -------------------------------------------------------------------------

def desk(p, x=0, y=0, rz=0, W=1.3, D=0.7, H=0.62, wide=1.0, pad=True):
    """A honey top, a drawer unit under the sitter's right, tapered legs on the left and a panel
    behind. wide stretches the legs' round section, for a desk the game squeezes sideways."""
    px, pw, lx = W / 2 - 0.18, 0.28, -(W / 2 - 0.1)
    parts = [
        slab(f'{p}top', W, D, 0.05, 0.05, (0, 0, H - 0.029), 'wood_honey', bevel=0.016, segments=2, n=4),
        slab(f'{p}ped', pw, D - 0.14, H - 0.12, 0.03, (px, 0.05, H / 2 + 0.01), 'laminate', bevel=0.012),
        slab(f'{p}pedfoot', pw - 0.05, D - 0.22, 0.07, 0.02, (px, 0.06, 0.035), 'wood_dark', bevel=0, n=2),
        slab(f'{p}legrail', 0.05, D - 0.2, 0.045, 0.01, (lx, 0, H - 0.075), 'wood_dark', bevel=0, n=1),
        # Nearly flush with the top's back edge: set further in, the overhang's shadow speckles it.
        front(f'{p}panel', W - 0.34, 0.32, 0.024, 0.03, -0.1, D / 2 - 0.026, H - 0.21, 'laminate'),
    ]
    if pad:
        # Things stand at H, so the wood stops a hair below it and the mat fills most of the gap.
        parts.append(slab(f'{p}mat', W - 0.44, 0.3, 0.006, 0.04, (-0.02, -0.17, H - 0.004), 'plastic_grey', bevel=0))
    for z, h in ((H - 0.17, 0.2), (H - 0.415, 0.24)):
        parts.append(front(f'{p}drawer{z}', pw - 0.05, h - 0.03, 0.022, 0.018, px, 0.114 - D / 2, z, 'laminate', bevel=0.006))
        parts.append(front(f'{p}pull{z}', 0.12, 0.024, 0.026, 0.01, px, 0.094 - D / 2, z + h / 2 - 0.05, 'wood_dark', bevel=0.004))
    for sy in (-1, 1):
        leg = cyl(f'{p}leg{sy}', 0.021, H - 0.045, (lx, sy * (D / 2 - 0.095), (H - 0.045) / 2), 'wood_dark', verts=10, bevel=0, r2=0.034, rot=(math.radians(-5 * sy), math.radians(4), 0))
        leg.scale = (wide, 1, 1)
        parts.append(leg)
    return place(parts, x, y, rz)


NOTES = ['rug_mustard', 'fabric_sage', 'fabric_rose', 'fabric_teal']


def note(name, size, x, y, z, i, turn=0.0):
    o = front(name, size, size, 0.006, 0.008, x, y, z, NOTES[i % len(NOTES)], n=1)
    o.rotation_euler[1] = turn
    return o


def board_face(p, W, H, Z, fy, x=0.0, seed=4, bars=4, notes=4):
    """One idea drawn large on a board at depth fy: boxes in a flow, a rising chart, sticky notes.
    It all stays within 6 mm of the board, behind the writing the game hangs in front of it."""
    rnd = random.Random(seed)
    parts, over = [], [fy - 0.0012 * i for i in range(3)]      # depths for strokes drawn over each other
    k = min(1.25, W / 1.4)
    cols = ['marker_blue', 'marker_green', 'marker_blue']
    bw, bh = 0.24 * k, 0.15 * k
    top, left = Z + H * 0.24, x - W / 2
    for i in range(3):
        bx = left + 0.2 * k + bw / 2 + i * (bw + 0.1 * k)
        parts.append(front(f'{p}edge{i}', bw, bh, 0.003, 0.03, bx, over[0], top, cols[i]))
        parts.append(front(f'{p}fill{i}', bw - 0.034, bh - 0.034, 0.003, 0.018, bx, over[1], top, 'mug'))
        parts.append(box(f'{p}word{i}', (bw * 0.5, 0.003, 0.02), (bx, over[2], top + 0.005), cols[i], bevel=0))
        if i:
            parts.append(box(f'{p}arrow{i}', (0.075 * k, 0.003, 0.02), (bx - bw / 2 - 0.052 * k, over[1], top), 'marker_orange', bevel=0))
    step = 0.1 * k
    for i in range(bars):
        h = H * (0.12 + 0.22 * (i / (bars - 1)) ** 1.4)
        parts.append(front(f'{p}bar{i}', 0.07 * k, h, 0.003, 0.012, left + 0.24 * k + i * step, over[0], Z - H * 0.4 + h / 2, ['marker_blue', 'marker_blue', 'marker_green', 'marker_orange'][i * 4 // bars], n=1))
    parts.append(box(f'{p}axis', (bars * step + 0.06, 0.003, 0.016), (left + 0.24 * k + (bars - 1) * step / 2, over[1], Z - H * 0.41), 'plastic_charcoal', bevel=0))
    for i in range(notes):
        parts.append(note(f'{p}note{i}', 0.115, x + W / 2 - 0.16 - (i % 2) * 0.14, over[1], Z - H * 0.02 - (i // 2) * 0.15, i, rnd.uniform(-0.14, 0.14)))
    return parts


def framed_board(p, W, H, Z, y):
    """A white board in a rounded honey frame, writable on both sides; its front is at y - 0.023."""
    return [
        front(f'{p}frame', W + 0.07, H + 0.07, 0.034, 0.055, 0, y, Z, 'wood_honey', bevel=0.01, n=4),
        front(f'{p}board', W - 0.01, H - 0.01, 0.046, 0.03, 0, y, Z, 'whiteboard'),
        slab(f'{p}tray', min(0.7, W * 0.5), 0.1, 0.024, 0.03, (0, y - 0.05, Z - H / 2 - 0.02), 'wood_honey', bevel=0.007, n=2),
    ]


def rolling_board(p, x=0, y=0, rz=0, W=1.4, H=0.85, Z=1.0, seed=4):
    parts = framed_board(p, W, H, Z, 0)
    low = Z - H / 2 - 0.03
    parts += [
        slab(f'{p}eraser', 0.12, 0.05, 0.04, 0.016, (0.24, -0.055, Z - H / 2 + 0.012), 'fabric_teal', bevel=0.008, n=2),
        cyl(f'{p}brace', 0.014, W - 0.24, (0, 0, 0.3), 'wood_dark', verts=8, bevel=0, rot=(0, math.pi / 2, 0)),
    ]
    for sx in (-1, 1):
        # Both pairs of legs start under the board, so either face stays clear to write on.
        parts.append(slab(f'{p}foot{sx}', 0.06, 0.12, 0.05, 0.02, (sx * (W / 2 - 0.14), 0, low), 'wood_dark', bevel=0.008, n=2))
        for sy in (-1, 1):
            a, b = Vector((sx * (W / 2 - 0.14), sy * 0.03, low)), Vector((sx * (W / 2 - 0.09), sy * 0.22, 0.05))
            d = a - b
            parts.append(cyl(f'{p}leg{sx}{sy}', 0.018, d.length, tuple((a + b) / 2), 'wood_dark', verts=8, bevel=0, r2=0.025, rot=tuple(d.to_track_quat('Z', 'Y').to_euler())))
            parts.append(uvsphere(f'{p}wheel{sx}{sy}', 0.036, (b.x, b.y, 0.036), 'plastic_charcoal', seg=8, rings=5))
    parts += board_face(p, W - 0.03, H - 0.03, Z, -0.023, seed=seed)
    for i, c in enumerate(['marker_blue', 'marker_green', 'marker_orange']):
        parts.append(cyl(f'{p}marker{i}', 0.014, 0.13, (-0.24 + i * 0.15, -0.06, Z - H / 2 + 0.006), c, verts=8, bevel=0, rot=(0, math.pi / 2, 0)))
    return place(parts, x, y, rz)


# ---- lounge -----------------------------------------------------------------------------------

def couch(p, x=0, y=0, rz=0, W=1.7, D=0.82, fabric='fabric_teal', pillow='fabric_mustard', throw='rug_mustard', blanket=None, head=-1):
    """A two-seater with plump cushions, a pillow at one end (head: -1 for -x, 1 for +x; a napper's
    head goes there) and a throw folded over the +x arm. blanket is the colour of one lying over the
    seat's front edge, at the end away from the pillow."""
    side = V(-head, 1, 1)
    F = Field((-0.95, -0.5, 0.05), (0.95, 0.52, 0.95), 0.011)
    F.add(rbox((0, 0.01, 0.235), (0.79, 0.37, 0.115), 0.05))
    F.add(rbox((0, 0.31, 0.45), (0.78, 0.085, 0.29), 0.08, rot(-7, 0, 0)), 0.03)
    for sx in (-1, 1):
        F.add(rbox((sx * 0.755, -0.01, 0.31), (0.092, 0.385, 0.18), 0.085), 0.02)
        F.add(tube([(sx * 0.762, -0.33, 0.465), (sx * 0.762, 0.3, 0.48)], [0.087, 0.087]), 0.03)
    # Frame and cushions are one closed skin: the game settles a sleeper by the first surface above
    # each point of the body, so a hidden inner surface would leave them sunk in.
    for sx in (-1, 1):
        F.add(ellipsoid((sx * 0.333, -0.09, 0.405), (0.326, 0.315, 0.077), None, 4.2))
        F.add(ellipsoid((sx * 0.333, 0.272, 0.56), (0.322, 0.09, 0.25), rot(-12, 0, 0), 4))
    parts = [F.mesh(f'{p}body', 1500, mat(fabric), soft=1.2)]
    if blanket:
        # A skin over the couch's own surface, cut to the piece that lies on the seat and hangs down in front.
        B = Field(tuple(F.lo), (0.95, 0.52, 0.95), F.h)
        B.D = np.maximum(F.D - 0.024, -(F.D + 0.012))
        B.keep(lambda q: np.abs(-head * q[..., 0] - 0.33 - 0.12 * q[..., 1]) - 0.21 - 0.01 * np.sin(q[..., 1] * 30), 0.015)
        B.keep(lambda q: q[..., 1] - 0.1 - head * 0.15 * q[..., 0], 0.015).keep(lambda q: 0.27 + 0.01 * np.sin(q[..., 0] * 34) - q[..., 2], 0.015)
        parts.append(B.mesh(f'{p}blanket', 280, mat(blanket), soft=1.6))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(cyl(f'{p}leg{sx}{sy}', 0.022, 0.126, (sx * 0.72, sy * 0.3, 0.066), 'wood_dark', verts=8, bevel=0, r2=0.034, rot=(math.radians(-8 * sy), math.radians(8 * sx), 0)))
    lean = rot(-22, 12, 0)

    def cushion(q):
        q = np.abs((q * side - V(-0.49, 0.145, 0.62)) @ lean)
        a, b = q[..., 0] / 0.175, q[..., 2] / 0.175
        swell = np.sqrt(np.clip((1 - a ** 2.6) * (1 - b ** 2.6), 0, 1))
        edge = np.maximum(q[..., 0], q[..., 2]) - 0.172 + 0.02 * (1 - np.maximum(a, b) * np.minimum(a, b))
        return np.maximum((q[..., 1] - 0.012 - 0.052 * swell) * 0.7, edge)
    x0, x1 = sorted((head * 0.76, head * 0.22))
    Q = Field((x0, -0.16, 0.36), (x1, 0.27, 0.88), 0.006)
    Q.add(cushion)
    parts.append(Q.mesh(f'{p}pillow', 240, mat(pillow), soft=1.6))
    if throw:
        arm = lambda q: np.minimum(tube([(0.762, -0.33, 0.465), (0.762, 0.3, 0.48)], [0.1, 0.1])(q), rbox((0.755, 0, 0.33), (0.106, 0.5, 0.17), 0.09)(q))
        G = Field((0.6, -0.36, 0.16), (0.95, 0.14, 0.64), 0.007)
        G.add(lambda q: np.maximum(arm(q), -(arm(q) + 0.02)))
        G.keep(lambda q: np.abs(q[..., 1] + 0.12) - 0.15 - 0.012 * np.sin(q[..., 2] * 40), 0.012)
        G.keep(lambda q: 0.24 + 0.012 * np.sin(q[..., 1] * 45) - q[..., 2], 0.01)
        parts.append(G.mesh(f'{p}throw', 240, mat(throw), soft=1.4))
    return place(squash(parts, W / 1.7, D / 0.82, 1), x, y, rz)


def armchair(p, x=0, y=0, rz=0, fabric='fabric_terracotta', tris=560):
    """A tub chair: a drum whose rim drops from the back to the arms, hollowed out over the seat."""
    F = Field((-0.48, -0.47, 0.05), (0.48, 0.5, 0.97), 0.009)

    def tub(q):
        a, b, c = np.abs(q[..., 0]), q[..., 1], q[..., 2]
        ring = ((a / 0.385) ** 3.4 + (np.abs(b) / 0.38) ** 3.4) ** (1 / 3.4) * 0.38
        top = 0.54 + 0.29 / (1 + np.exp(-(b - 0.12) * 14))
        drum = smax(smax(ring - 0.38, (c - top) * 0.75, 0.09), 0.13 - c, 0.07)
        inner = ((a / 0.262) ** 4 + (np.abs(np.maximum(b, -0.05) + 0.02) / 0.245) ** 4) ** 0.25 * 0.255 - 0.255
        return smax(drum, -smax(inner, 0.33 - c, 0.03), 0.05)
    F.add(tub)
    parts = [F.mesh(f'{p}tub', tris, mat(fabric), soft=1.5),
             pad(f'{p}seat', (0, -0.05, 0.4), (0.262, 0.3, 0.075), fabric, 180, n=3.6, puff=0.12, voxel=0.008),
             pad(f'{p}lumbar', (0, 0.19, 0.6), (0.2, 0.065, 0.12), 'paper_sheet', 120, n=3.2, puff=0.2, r=rot(-14, 0, 0), voxel=0.008)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(cyl(f'{p}leg{sx}{sy}', 0.02, 0.146, (sx * 0.27, sy * 0.26, 0.076), 'wood_dark', verts=8, bevel=0, r2=0.032, rot=(math.radians(-10 * sy), math.radians(10 * sx), 0)))
    return place(parts, x, y, rz)


BOOKS = ['fabric_teal', 'fabric_mustard', 'fabric_terracotta', 'paper_sheet', 'fabric_slate', 'fabric_sage']


def bookshelf(p, x=0, y=0, rz=0, W=0.95, D=0.34, H=1.6, seed=11, wood='wood_honey'):
    """Thick books in runs of colour, with a plant, a globe, a crate or a flat pile on each shelf."""
    rnd = random.Random(seed)
    T, base = 0.045, 0.1
    parts = [box(f'{p}back', (W - T, 0.02, H - base - 0.02), (0, D / 2 - 0.012, base + (H - base) / 2), 'wood_light', bevel=0)]
    for sx in (-1, 1):
        parts.append(slab(f'{p}side{sx}', H - base, D, T, 0.05, (sx * (W / 2 - T / 2), 0, base + (H - base) / 2), wood, bevel=0.01, rot=(0, math.pi / 2, 0)))
        for sy in (-1, 1):
            parts.append(cyl(f'{p}leg{sx}{sy}', 0.018, base + 0.01, (sx * (W / 2 - 0.09), sy * (D / 2 - 0.07), (base + 0.01) / 2), 'wood_dark', verts=8, bevel=0, r2=0.028))
    n = max(3, round(H / 0.4))
    zs = [base + T / 2 + i * (H - base - T) / n for i in range(n + 1)]
    for i, z in enumerate(zs):
        parts.append(box(f'{p}shelf{i}', (W - 2 * T + 0.004, D - 0.02, T * 0.8), (0, 0.006, z), wood, bevel=0))
    c, yellow = seed, 0
    for s in range(n):
        z0, room = zs[s] + T * 0.4, zs[s + 1] - zs[s] - T * 0.8
        xx, end = -W / 2 + T + 0.015, W / 2 - T - 0.015
        gap = (s + seed) % 3                     # which third of the shelf holds something that is not a book
        while xx < end - 0.05:
            u = (xx + W / 2) / W
            if gap / 3 <= u < gap / 3 + 0.06 and xx < end - 0.2:
                cx, what = xx + 0.1, (s + seed) % 4
                if what == 0:
                    parts += settle(squash(rosette(f'{p}pl{s}', s + 1), 0.5, 0.5, 0.5), cx, -0.03, z0)
                elif what == 1:
                    parts.append(uvsphere(f'{p}globe{s}', 0.075, (cx, -0.02, z0 + 0.12), 'marker_blue', seg=12, rings=8))
                    parts.append(cyl(f'{p}globef{s}', 0.05, 0.05, (cx, -0.02, z0 + 0.025), 'gold', verts=12, bevel=0, r2=0.018))
                elif what == 2:
                    for k in range(3):
                        parts.append(slab(f'{p}flat{s}{k}', 0.19 - k * 0.012, 0.23, 0.045, 0.014, (cx, -0.02, z0 + 0.023 + k * 0.046), BOOKS[(c + k * 2) % len(BOOKS)], bevel=0, n=2, rot=(0, 0, 0.12 * (k - 1))))
                else:
                    parts.append(slab(f'{p}crate{s}', 0.19, 0.24, 0.16, 0.025, (cx, -0.02, z0 + 0.08), 'cardboard', bevel=0.01, n=2))
                    parts.append(front(f'{p}label{s}', 0.09, 0.05, 0.006, 0.012, cx, -0.142, z0 + 0.09, 'paper_sheet'))
                xx += 0.215
                continue
            w, h, d = rnd.uniform(0.042, 0.07), room * rnd.uniform(0.66, 0.9), rnd.uniform(0.2, 0.25)
            if xx + w > end:
                break
            if rnd.random() < 0.3:
                c += 1
            # A long run of mustard reads as one yellow block, so past the second book it turns slate.
            colour = BOOKS[c % len(BOOKS)]
            yellow = yellow + 1 if colour == 'fabric_mustard' else 0
            if yellow > 2:
                colour = 'fabric_slate'
            lean = 0.16 if rnd.random() < 0.1 and xx + w + 0.06 < end else 0
            cx, y0 = xx + w / 2 + h / 2 * math.sin(lean), -D / 2 + 0.05 + d / 2
            parts.append(box(f'{p}book{s}_{xx:.3f}', (w, d, h), (cx, y0, z0 + h / 2 * math.cos(lean) + w / 2 * math.sin(lean)), colour, bevel=0, rot=(0, lean, 0)))
            if w > 0.06 and not lean:
                parts.append(box(f'{p}band{s}_{xx:.3f}', (w + 0.002, 0.004, 0.028), (cx, y0 - d / 2 - 0.001, z0 + h * 0.76), 'gold' if c % 2 else 'mug', bevel=0))
            xx += w + 0.004 + h * math.sin(lean)
    return place(parts, x, y, rz)


def side_table(p, x=0, y=0, rz=0, r=0.22, h=0.48):
    """A round top on three splayed wooden legs."""
    parts = [lathe(f'{p}top', [(0.001, -0.04), (r - 0.025, -0.04), (r, -0.02), (r - 0.008, 0), (0.001, 0)], (0, 0, h), 'wood_honey', steps=22)]
    for i in range(3):
        a = math.radians(30 + i * 120)
        t, b = Vector((math.cos(a) * r * 0.5, math.sin(a) * r * 0.5, h - 0.035)), Vector((math.cos(a) * r * 0.85, math.sin(a) * r * 0.85, 0.004))
        parts.append(cyl(f'{p}leg{i}', 0.014, (t - b).length, tuple((t + b) / 2), 'wood_dark', verts=8, bevel=0, r2=0.022, rot=tuple((t - b).to_track_quat('Z', 'Y').to_euler())))
    return place(parts, x, y, rz)


def pile(p, x, y, z, n=2, seed=3):
    """A few books lying on each other."""
    rnd = random.Random(seed)
    return [slab(f'{p}{k}', rnd.uniform(0.16, 0.21), rnd.uniform(0.2, 0.24), 0.045, 0.014, (x, y, z + 0.0235 + k * 0.046), BOOKS[(seed + k * 2) % len(BOOKS)], bevel=0, n=2, rot=(0, 0, rnd.uniform(-0.3, 0.3))) for k in range(n)]


# ---- server racks -----------------------------------------------------------------------------

UNITS = ['ups', 'drives', 'server', 'drives', 'server', 'switch']


def rack(p, x=0, y=0, rz=0, W=0.6, D=0.68, H=1.56, glass_door=False, led='rack_led'):
    """A rack of six units with patch cords, or behind a glass door. LEDs are named <led>_NN."""
    hb = H - 0.07
    # An open rack's front is set back, so the cords end within 4 cm of D and the rack keeps its centre:
    # people stand and gather by the model's bounds.
    back = 0 if glass_door else 0.036
    parts = [
        slab(f'{p}body', W, D - back, hb, 0.055, (0, back / 2, 0.065 + hb / 2), 'plastic_charcoal', bevel=0.02),
        slab(f'{p}plinth', W - 0.07, D - 0.07 - back, 0.07, 0.04, (0, back / 2, 0.035), 'metal_dark', bevel=0, n=2),
        slab(f'{p}cap', W - 0.14, D - 0.2, 0.03, 0.05, (0, 0.03, H - 0.005), 'metal_dark', bevel=0.01),
    ]
    for i in range(3):
        parts.append(box(f'{p}grille{i}', (W - 0.26, 0.05, 0.012), (0, -0.08 + i * 0.11, H + 0.014), 'plastic_charcoal', bevel=0))
    if not glass_door:
        for sx in (-1, 1):
            parts.append(slab(f'{p}side{sx}', H - 0.34, D - 0.2, 0.012, 0.05, (sx * (W / 2 - 0.004), 0.03, H / 2 + 0.02), 'metal_dark', bevel=0, n=2, rot=(0, math.pi / 2, 0)))
    step = (H - 0.3) / 6
    face = -D / 2 - 0.005 + (0.03 if glass_door else back)
    uh = step * 0.86
    for i, kind in enumerate(UNITS):
        z = 0.25 + i * step
        f = face - 0.017
        parts.append(front(f'{p}unit{i}', W - 0.09, uh, 0.03, 0.02, 0, face, z, {'drives': 'metal_soft', 'server': 'plastic_grey', 'ups': 'metal_dark', 'switch': 'metal_dark'}[kind]))
        if kind == 'drives':
            for r in range(2):
                for c in range(4):
                    cx, cz = -0.075 + c * 0.086, z + (r - 0.5) * uh * 0.44
                    parts.append(box(f'{p}bay{i}{r}{c}', (0.072, 0.012, uh * 0.36), (cx, f - 0.003, cz), 'plastic_charcoal', bevel=0))
                    if not glass_door and (r + c + i) % 2:
                        parts.append(box(f'{p}tab{i}{r}{c}', (0.05, 0.008, 0.012), (cx, f - 0.012, cz - uh * 0.11), 'marker_blue' if (r + c + i) % 3 else 'marker_orange', bevel=0))
        elif kind == 'server':
            for r in range(3):
                parts.append(box(f'{p}slot{i}{r}', (0.3, 0.006, 0.018), (0.05, f, z + (r - 1) * uh * 0.27), 'plastic_charcoal', bevel=0))
        elif kind == 'ups':
            parts.append(front(f'{p}lcd{i}', 0.2, uh * 0.5, 0.012, 0.014, 0.04, f, z, 'plastic_charcoal'))
            parts.append(cyl(f'{p}knob{i}', 0.026, 0.024, (0.2, f, z), 'marker_orange', verts=10, bevel=0, rot=(math.pi / 2, 0, 0)))
        else:
            for c in range(6):
                parts.append(box(f'{p}port{i}{c}', (0.034, 0.008, 0.04), (-0.08 + c * 0.052, f, z - 0.02), 'plastic_charcoal', bevel=0))
            if not glass_door:
                # Patch cords loop down over the units below and back in lower on the right.
                for c, col in enumerate(['marker_orange', 'marker_blue', 'marker_green']):
                    x0, x1, drop = -0.05 + c * 0.075, 0.2 + c * 0.018, 0.2 + c * 0.13
                    parts.append(pipe(f'{p}cord{c}', [(x0, f, z - 0.02), (x0 + 0.01, f - 0.036, z - 0.06), ((x0 + x1) / 2, f - 0.04, z - drop * 0.75), (x1, f - 0.028, z - drop), (x1 + 0.03, f + 0.004, z - drop + 0.03)], [0.012] * 5, col, 64, voxel=0.0045))
    if glass_door:
        fz = 0.06 + (H - 0.06) / 2
        for sx in (-1, 1):
            parts.append(box(f'{p}dframe{sx}', (0.045, 0.034, H - 0.1), (sx * (W / 2 - 0.022), -D / 2 - 0.01, fz), 'metal_soft', bevel=0.012, segments=1))
        parts.append(box(f'{p}dhandle', (0.026, 0.036, 0.34), (W / 2 - 0.08, -D / 2 - 0.04, fz), 'metal_soft', bevel=0.012, segments=1))
    place(parts, x, y, rz)
    leds = []
    for i in range(6):
        for j in range(2):
            # Behind a glass door the LEDs sit on the body front, clear of both the body and the glass.
            ly, ld = (-D / 2 - 0.004, 0.008) if glass_door else (face - 0.019, 0.012)
            leds.append(box(f'{led}_{i * 2 + j:02d}', (0.032, ld, 0.032), (-W / 2 + 0.1 + j * 0.05, ly, 0.25 + i * step + step * 0.2), 'led', bevel=0))
    place(leds, x, y, rz)
    if glass_door:
        place([plane(f'{p}glass', W - 0.08, H - 0.14, (0, -D / 2 - 0.012, 0.06 + (H - 0.06) / 2), 'glass')], x, y, rz)
    return parts


# ---- screens ----------------------------------------------------------------------------------

def monitor(p, x=0, y=0, z=0, rz=0, W=0.62, H=0.38, screen='monitor_screen'):
    Z = 0.37
    parts = [
        front(f'{p}front', 0.62, 0.38, 0.026, 0.026, 0, -0.0045, Z, 'plastic_charcoal', n=3),
        front(f'{p}shell', 0.608, 0.373, 0.034, 0.03, 0, 0.021, Z, 'plastic_white', bevel=0.013, n=3),
        front(f'{p}hub', 0.13, 0.13, 0.04, 0.03, 0, 0.042, Z - 0.04, 'metal_soft', n=3),
        pipe(f'{p}neck', [(0, 0.062, 0.03), (0, 0.072, 0.13), (0, 0.05, 0.32)], [0.026, 0.022, 0.024], 'metal_soft', 64, voxel=0.005),
        slab(f'{p}foot', 0.24, 0.165, 0.02, 0.065, (0, 0.021, 0.01), 'plastic_white', bevel=0.007),
    ]
    settle(squash(parts, W / 0.62, 1, H / 0.38), x, y, z, rz)
    settle([plane(screen, W - 0.04, H - 0.05, (0, -0.0184, Z * H / 0.38 + 0.006), 'screen')], x, y, z, rz)
    return parts


def laptop(p, x=0, y=0, z=0, rz=0, screen='laptop_screen', trim='plastic_white'):
    W, D, tilt = 0.34, 0.24, math.radians(-18)
    lean = (math.pi / 2 + tilt, 0, 0)
    hz, hy = 0.018 + 0.11 * math.cos(tilt), D / 2 + 0.11 * math.sin(-tilt) - 0.005
    ny, nz = -math.cos(tilt), math.sin(-tilt)      # the way the screen faces
    parts = [
        slab(f'{p}base', W, D, 0.018, 0.022, (0, 0, 0.009), 'metal_soft', bevel=0.006),
        slab(f'{p}keys', W - 0.05, D * 0.42, 0.003, 0.008, (0, 0.025, 0.019), 'plastic_charcoal', bevel=0, n=1),
        slab(f'{p}track', 0.1, 0.055, 0.003, 0.008, (0, -0.075, 0.0185), trim, bevel=0, n=1),
        slab(f'{p}lid', W, 0.226, 0.012, 0.022, (0, hy, hz), 'metal_soft', bevel=0.004, rot=lean),
        slab(f'{p}bezel', W - 0.012, 0.212, 0.002, 0.016, (0, hy + 0.0057 * ny, hz + 0.0057 * nz), 'plastic_charcoal', bevel=0, rot=lean),
        cyl(f'{p}mark', 0.02, 0.003, (0, hy - 0.007 * ny, hz - 0.007 * nz), trim, verts=10, bevel=0, rot=lean),
    ]
    settle(parts, x, y, z, rz)
    settle([plane(screen, W - 0.03, 0.19, (0, hy + 0.0078 * ny, hz + 0.0078 * nz), 'screen', rot=lean)], x, y, z, rz)
    return parts


def display(name, W, H, x, y, z, r=0.05, t=0.06, edge=0.03, bevel=0.012, n=3):
    """A wall screen: a near-black rounded frame, its front at depth y, round a <name>_screen quad."""
    plane(f'{name}_screen', W - 2 * edge, H - 2 * edge, (x, y - 0.002, z), 'screen')
    return [front(f'{name}_frame', W, H, t, r, x, y + t / 2, z, 'plastic_charcoal', bevel=bevel, n=n)]


def split_tall(parts, model, is_tall, screens):
    """Joins an item into two objects: <model>, and <model>_tall, the upright part at its back that
    would hide whoever is at the item. The office takes the second one down when its back is to the
    camera. is_tall(name) picks the parts; objects whose name starts with one of `screens` go with it."""
    keep = [o for o in parts if not is_tall(o.name)]
    tall = common.join([o for o in parts if is_tall(o.name)], f'{model}_tall')
    common.join(keep, model)
    bpy.context.view_layer.update()
    for o in list(bpy.context.scene.objects):
        if o.name.startswith(screens):
            common.parent(o, tall)


def monitor_wall(p, y=0, W=2.3, H=1.2, Z=1.38, tiles=None, leds=3, depth=0.5):
    """A big screen on two wooden posts over a rounded sideboard, one door of which is a slatted vent
    with the status lights (wall_led_N) behind it. tiles=(cols, rows) draws seams over the screen."""
    parts = display('wall', W, H, 0, y + 0.02, Z, r=0.08, t=0.085, edge=0.05, bevel=0.018, n=4)
    parts.append(front(f'{p}back', W * 0.7, H * 0.6, 0.04, 0.06, 0, y + 0.122, Z, 'metal_dark'))
    for sx in (-1, 1):
        parts.append(front(f'{p}post{sx}', 0.15, Z, 0.055, 0.05, sx * W * 0.35, y + 0.15, Z / 2, 'wood_honey', bevel=0.012))
    if tiles:
        cols, rows = tiles
        for i in range(1, cols):
            parts.append(box(f'{p}seamv{i}', (0.018, 0.006, H - 0.1), (-W / 2 + W * i / cols, y + 0.0165, Z), 'plastic_charcoal', bevel=0))
        for j in range(1, rows):
            parts.append(box(f'{p}seamh{j}', (W - 0.1, 0.0066, 0.018), (0, y + 0.0165, Z - H / 2 + H * j / rows), 'plastic_charcoal', bevel=0))
    cw, cy, n = 2.0, y + 0.07 - depth / 2, 4
    face, dw = cy - depth / 2, (cw - 0.2) / n
    parts += [
        slab(f'{p}body', cw, depth, 0.44, 0.09, (0, cy, 0.362), 'plastic_grey', bevel=0.016, n=4),
        slab(f'{p}top', cw + 0.04, depth + 0.04, 0.046, 0.1, (0, cy, 0.607), 'wood_honey', bevel=0.014, segments=2, n=4),
    ]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(cyl(f'{p}foot{sx}{sy}', 0.022, 0.15, (sx * (cw / 2 - 0.14), cy + sy * (depth / 2 - 0.1), 0.075), 'wood_dark', verts=10, bevel=0, r2=0.032))
    dyn = []
    for i in range(n):
        x = (i - (n - 1) / 2) * dw
        if i != 2:
            parts.append(front(f'{p}door{i}', dw - 0.03, 0.35, 0.024, 0.03, x, face - 0.006, 0.365, 'laminate', bevel=0.006))
            parts.append(front(f'{p}pull{i}', 0.12, 0.022, 0.02, 0.009, x, face - 0.022, 0.485, 'wood_dark'))
            continue
        parts.append(front(f'{p}bay', dw - 0.03, 0.35, 0.014, 0.03, x, face - 0.003, 0.365, 'plastic_charcoal'))
        for k in range(5):
            parts.append(front(f'{p}slat{k}', dw - 0.075, 0.026, 0.018, 0.01, x, face - 0.017, 0.245 + k * 0.06, 'plastic_grey'))
        for k in range(leds):
            dyn.append(box(f'wall_led_{k}', (0.05, 0.012, 0.024), (x + (k % 3 - 1) * 0.12, face - 0.014, 0.455 - 0.06 * (k // 3) - 0.0005, ), 'led', bevel=0))
    return parts


# ---- awards and stools -------------------------------------------------------------------------

def trophy(p, x, y, z, s=1.0, kind='cup', fine=False, gold='gold'):
    """An award on a stepped plinth: a two-handled cup, a star, a shield-shaped plaque or a glass orb.
    fine is for the big ones."""
    parts = [
        slab(f'{p}plinth', 0.2, 0.2, 0.05, 0.05, (0, 0, 0.025), 'wood_dark', bevel=0.008 if fine else 0),
        slab(f'{p}step', 0.145, 0.145, 0.04, 0.04, (0, 0, 0.07), 'wood_dark', bevel=0),
    ]
    if kind == 'cup':
        bowl = [(0.05, 0.09), (0.046, 0.108), (0.018, 0.128), (0.017, 0.165), (0.05, 0.192), (0.1, 0.25), (0.112, 0.35), (0.122, 0.362), (0.108, 0.366), (0.088, 0.27), (0.001, 0.235)]
        parts.append(lathe(f'{p}bowl', bowl, (0, 0, 0), gold, steps=18 if fine else 10))
        for sx in (-1, 1):
            parts.append(torus(f'{p}handle{sx}', 0.05, 0.014, (sx * 0.115, 0, 0.285), gold, rot=(math.pi / 2, 0, 0), major_seg=14 if fine else 8, minor_seg=5 if fine else 4))
    elif kind == 'star':
        pts = [((0.112 if i % 2 == 0 else 0.054) * math.cos(math.radians(90 + 36 * i)), (0.112 if i % 2 == 0 else 0.054) * math.sin(math.radians(90 + 36 * i))) for i in range(10)]
        parts.append(cyl(f'{p}stem', 0.022, 0.13, (0, 0, 0.15), gold, verts=8, bevel=0, r2=0.014))
        parts.append(outline(f'{p}star', pts, 0.045, (0, 0, 0.29), gold, bevel=0.012))
    elif kind == 'plaque':
        parts.append(front(f'{p}shield', 0.2, 0.25, 0.035, 0.075, 0, 0, 0.215, 'wood_honey', n=4))
        parts.append(front(f'{p}plate', 0.135, 0.16, 0.012, 0.045, 0, -0.022, 0.22, gold, n=3))
    else:
        parts.append(cyl(f'{p}cradle', 0.035, 0.06, (0, 0, 0.12), gold, verts=10, bevel=0, r2=0.05))
        parts.append(uvsphere(f'{p}orb', 0.085, (0, 0, 0.225), 'fabric_teal', seg=12, rings=8))
    return settle(squash(parts, s, s, s), x, y, z)


def outline(name, pts, t, loc, material, bevel=0.0):
    """A flat shape cut from a board t thick, its outline given as (x, z) points, facing the viewer."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    near, far = [[bm.verts.new((px, sy * t / 2, pz)) for px, pz in pts] for sy in (-1, 1)]
    bm.faces.new(near)
    bm.faces.new(list(reversed(far)))
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((near[j], near[i], far[i], far[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.location = loc
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    _finish(o, name, material, bevel, 1)
    return o if bevel else crisp(o)


def stool(p, x, y, h=0.62, seat='fabric_terracotta'):
    """A padded round seat on a flared foot, with a foot ring."""
    parts = [
        lathe(f'{p}seat', [(0.001, h - 0.07), (0.15, h - 0.07), (0.172, h - 0.05), (0.172, h - 0.025), (0.14, h - 0.004), (0.001, h)], (0, 0, 0), seat, steps=16),
        lathe(f'{p}foot', [(0.001, 0), (0.16, 0), (0.158, 0.016), (0.045, 0.036), (0.025, 0.07), (0.023, h - 0.068)], (0, 0, 0), 'metal_soft', steps=14),
        torus(f'{p}ring', 0.125, 0.012, (0, 0, h * 0.36), 'metal_soft', major_seg=14, minor_seg=5),
    ]
    return place(parts, x, y, 0)


# ---- plants -----------------------------------------------------------------------------------

def tall_plant(p='', seed=5, sparse=False):
    """Three woody stems of broad leaves in a banded pot on a saucer. sparse is for smaller ones."""
    rnd = random.Random(seed)
    fewer, steps = (2, 3) if sparse else (0, 4)
    parts = [
        lathe(f'{p}pot', [(0.001, 0.02), (0.15, 0.02), (0.165, 0.035), (0.215, 0.31), (0.243, 0.32), (0.25, 0.345), (0.25, 0.39), (0.238, 0.405), (0.205, 0.37)], (0, 0, 0), 'pot_terracotta', steps=18),
        lathe(f'{p}saucer', [(0.2, 0.0), (0.225, 0.03), (0.15, 0.03)], (0, 0, 0), 'pot_cream', steps=18),
        lathe(f'{p}band', [(0.1885, 0.15), (0.19, 0.147), (0.2065, 0.243), (0.205, 0.246)], (0, 0, 0), 'pot_cream', steps=18),
        cyl(f'{p}soil', 0.21, 0.02, (0, 0, 0.375), 'soil', verts=14, bevel=0),
    ]
    k = 0
    for s, ((x0, y0), (x1, y1), top, n) in enumerate([((0, 0), (0.05, -0.03), 1.2, 9), ((-0.06, 0.03), (-0.2, 0.09), 0.93, 7), ((0.07, 0.04), (0.2, 0.12), 0.8, 6)]):
        n -= fewer
        mid = ((x0 + x1) / 2 + 0.02 * (-1) ** s, (y0 + y1) / 2, (0.38 + top) / 2)
        parts.append(pipe(f'{p}stem{s}', [(x0, y0, 0.37), mid, (x1, y1, top)], [0.02, 0.017, 0.012], 'wood_dark', 48, voxel=0.006))
        for i in range(n):
            u = (i + 0.5) / n
            h = top - (1 - u) * (top - 0.38) * 0.62
            f = (h - 0.38) / (top - 0.38)
            b = (x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, h)
            yaw = s * 1.3 + i * 2.4 + rnd.uniform(-0.2, 0.2)
            L = 0.38 - 0.09 * u + rnd.uniform(-0.02, 0.03)
            parts.append(leaf(f'{p}leaf{k}', b, yaw, math.radians(26 + 40 * u), L, L * 0.66, math.radians(66), GREENS[(i + s) % 4], stations=steps))
            k += 1
        parts.append(leaf(f'{p}leaf{k}', (x1, y1, top - 0.02), s * 2.0, math.radians(76), 0.27, 0.15, math.radians(30), 'leaf_light'))
        k += 1
    return parts


def bush(p='', seed=9):
    """Three rings of broad leaves in a cream pot dipped in terracotta."""
    rnd = random.Random(seed)
    parts = [
        lathe(f'{p}pot', [(0.105, 0), (0.12, 0.012), (0.158, 0.13), (0.162, 0.2), (0.155, 0.225), (0.14, 0.228), (0.135, 0.21)], (0, 0, 0), 'pot_cream', steps=16),
        lathe(f'{p}dip', [(0.1065, 0.001), (0.122, 0.012), (0.1435, 0.078), (0.141, 0.08)], (0, 0, 0), 'pot_terracotta', steps=16),
        cyl(f'{p}soil', 0.139, 0.012, (0, 0, 0.21), 'soil', verts=14, bevel=0),
    ]
    k = 0
    for ring, (n, pitch, L, r) in enumerate([(6, 34, 0.21, 0.05), (5, 58, 0.26, 0.03), (4, 80, 0.29, 0.012)]):
        for i in range(n):
            yaw = i * 2 * math.pi / n + ring * 0.5 + rnd.uniform(-0.12, 0.12)
            b = (math.cos(yaw) * r, math.sin(yaw) * r, 0.212)
            parts.append(leaf(f'{p}leaf{k}', b, yaw, math.radians(pitch + rnd.uniform(-5, 5)), L, L * 0.6, math.radians(60 - ring * 12), GREENS[(i + ring * 2) % 4]))
            k += 1
    return parts


def shelf_pot(p, pot):
    return [
        lathe(f'{p}pot', [(0.105, 0), (0.158, 0.13), (0.162, 0.2), (0.15, 0.228), (0.135, 0.21)], (0, 0, 0), pot, steps=12),
        cyl(f'{p}soil', 0.137, 0.012, (0, 0, 0.21), 'soil', verts=12, bevel=0),
    ]


def blades(p='', seed=0, pot='pot_terracotta'):
    """A small pot of upright sword leaves."""
    rnd = random.Random(seed)
    parts = shelf_pot(p, pot)
    for i in range(8):
        yaw, r = i * 2.4, 0.02 + 0.011 * i
        parts.append(leaf(f'{p}blade{i}', (math.cos(yaw) * r, math.sin(yaw) * r, 0.2), yaw, math.radians(88 - i * 1.6), 0.46 - 0.024 * i + rnd.uniform(-0.03, 0.03), 0.085, math.radians(-4), ['leaf_dark', 'leaf_dark', 'leaf_light'][i % 3], stations=3, cup=0.5))
    return parts


def mop(p='', seed=0, pot='fabric_teal'):
    """A small pot with a clipped ball of tight leaves."""
    rnd = random.Random(seed)
    F = Field((-0.24, -0.24, 0.15), (0.24, 0.24, 0.57), 0.009)
    for c, r in (((0, 0, 0.36), 0.135), ((0.05, -0.03, 0.29), 0.1)):
        F.add(ellipsoid(c, (r, r, r * 0.88)), 0.02)
        m = int(60 * (r / 0.2) ** 2)
        for i in range(m):
            z = 1 - (i + 0.5) / m * 1.9
            a, q, t = i * 2.39996 + rnd.uniform(-0.25, 0.25), math.sqrt(max(0, 1 - z * z)), 0.036 * rnd.uniform(0.75, 1.2)
            F.add(ellipsoid((c[0] + q * math.cos(a) * r, c[1] + q * math.sin(a) * r, c[2] + z * r * 0.88), (t, t, t * 0.8)), 0.022)
    return shelf_pot(p, pot) + [F.mesh(f'{p}mop', 200,mat('leaf_light'), soft=2.6)]


def trailing_plant(p, x, y, z, s=1.0, seed=2):
    """A small square pot with three vines hanging over its front edge."""
    rnd = random.Random(seed)
    parts = [slab(f'{p}tp', 0.19, 0.19, 0.13, 0.05, (0, 0, 0.065), ['pot_terracotta', 'pot_cream', 'rug_mustard'][seed % 3], bevel=0)]
    for i in range(6):
        parts.append(leaf(f'{p}top{i}', (0, 0, 0.12), i * 1.05, math.radians(48), 0.17, 0.11, math.radians(70), GREENS[(i + seed) % 4], stations=2))
    for v in range(3):
        px, py, pz = (v - 1) * 0.075, -0.1, 0.12
        for j in range(3 + (v + seed) % 2):
            parts.append(leaf(f'{p}vine{v}{j}', (px, py, pz), -math.pi / 2 + (-1) ** j * 0.9, math.radians(-25), 0.1, 0.075, math.radians(50), GREENS[(j + v) % 4], stations=2))
            pz -= 0.062
            py -= 0.006 + rnd.uniform(0, 0.004)
    return settle(squash(parts, s, s, s), x, y, z)


def rosette(p='', seed=0, pot='pot_cream'):
    """A small potted rosette, for shelves and tops."""
    rnd = random.Random(seed)
    return shelf_pot(p, pot) + [leaf(f'{p}ros{i}', (0, 0, 0.21), i * 2.4 + rnd.uniform(-0.1, 0.1), math.radians(30 + i * 5.5), 0.25, 0.15, math.radians(50 - i * 2), GREENS[(i + seed) % 4], stations=2) for i in range(9)]


# ---- coffee -----------------------------------------------------------------------------------

def mug(p, x, y, z, material='mug'):
    return [
        lathe(f'{p}mug', [(0.03, 0), (0.041, 0.012), (0.045, 0.09), (0.039, 0.09), (0.036, 0.03), (0.001, 0.03)], (x, y, z), material, steps=11),
        torus(f'{p}mugh', 0.022, 0.0075, (x + 0.05, y, z + 0.05), material, rot=(math.pi / 2, 0, 0), major_seg=9, minor_seg=4),
    ]


def counter(p, x=0, y=0, rz=0, W=0.95, D=0.56, H=0.82, body='laminate', top='wood_honey', doors=2):
    parts = [
        slab(f'{p}cabinet', W, D - 0.04, H - 0.1, 0.03, (0, 0.02, 0.07 + (H - 0.1) / 2), body, bevel=0.01, n=2),
        slab(f'{p}kick', W - 0.08, D - 0.12, 0.08, 0.02, (0, 0.04, 0.04), 'wood_walnut', bevel=0, n=2),
        slab(f'{p}counter', W + 0.05, D + 0.04, 0.05, 0.035, (0, 0, H), top, bevel=0.016, segments=2),
    ]
    dw = W / doors
    for i in range(doors):
        dx = -W / 2 + dw * (i + 0.5)
        parts.append(front(f'{p}door{i}', dw - 0.05, H - 0.2, 0.024, 0.03, dx, -D / 2 + 0.004, 0.09 + (H - 0.2) / 2, body, bevel=0.008))
        parts.append(front(f'{p}pull{i}', 0.13, 0.026, 0.03, 0.012, dx, -D / 2 - 0.02, H - 0.17, 'wood_dark', bevel=0.004))
    return place(parts, x, y, rz)


def drip_maker(p, x, y, z, body='plastic_charcoal', label='mug'):
    """A filter machine: a tower and a head over a round glass jug, half full."""
    parts = [
        slab(f'{p}base', 0.22, 0.27, 0.045, 0.05, (0, 0, 0.0225), body, bevel=0.012),
        slab(f'{p}tower', 0.2, 0.09, 0.32, 0.035, (0, 0.09, 0.18), body, bevel=0),
        slab(f'{p}head', 0.22, 0.25, 0.085, 0.06, (0, 0.01, 0.315), body, bevel=0.02),
        front(f'{p}face', 0.12, 0.03, 0.01, 0.01, 0, -0.117, 0.315, label),
        lathe(f'{p}brew', [(0.068, 0.0), (0.084, 0.04), (0.08, 0.085)], (0, -0.04, 0.046), 'coffee', steps=16),
        lathe(f'{p}glass', [(0.08, 0.085), (0.06, 0.13), (0.052, 0.15), (0.058, 0.16), (0.001, 0.158)], (0, -0.04, 0.046), 'glass_frame', steps=16),
        torus(f'{p}jugh', 0.042, 0.011, (0, -0.145, 0.115), 'plastic_charcoal', rot=(math.pi / 2, 0, math.pi / 2), major_seg=12, minor_seg=5),
    ]
    return settle(parts, x, y, z)


def espresso_machine(p, x, y, z, s=1.0, body='plastic_charcoal', groups=1, led='coffee_led'):
    """A lever machine with a coloured top, cups warming on it and a mug under each group."""
    W = 0.36 * (1 + 0.45 * (groups - 1))
    accent = 'fabric_mustard' if groups == 1 else 'fabric_terracotta'
    parts = [
        slab(f'{p}back', W, 0.2, 0.36, 0.05, (0, 0.11, 0.2), body, bevel=0),
        slab(f'{p}head', W + 0.02, 0.37, 0.15, 0.06, (0, 0.035, 0.345), accent, bevel=0.03, segments=2),
        slab(f'{p}tray', W, 0.36, 0.045, 0.05, (0, 0.0, 0.024), body, bevel=0.012),
        slab(f'{p}grid', W - 0.08, 0.16, 0.006, 0.02, (0, -0.08, 0.049), 'metal_dark', bevel=0, n=1),
        slab(f'{p}warmer', W - 0.06, 0.26, 0.016, 0.04, (0, 0.04, 0.426), 'metal_soft', bevel=0),
        front(f'{p}plate', W - 0.06, 0.09, 0.02, 0.025, 0, -0.147, 0.352, 'metal_soft'),
        cyl(f'{p}gauge', 0.03, 0.012, (W / 2 - 0.085, -0.162, 0.352), 'mug', verts=12, bevel=0, rot=(math.pi / 2, 0, 0)),
        box(f'{p}needle', (0.005, 0.004, 0.024), (W / 2 - 0.083, -0.17, 0.357), 'metal_dark', bevel=0, rot=(0, 0.6, 0)),
        pipe(f'{p}wand', [(W / 2 - 0.02, -0.1, 0.3), (W / 2 + 0.03, -0.13, 0.27), (W / 2 + 0.035, -0.14, 0.12)], [0.011, 0.01, 0.009], 'metal_soft', 54),
    ]
    for g in range(groups):
        gx = (g - (groups - 1) / 2) * 0.2
        parts.append(cyl(f'{p}group{g}', 0.05, 0.05, (gx, -0.08, 0.255), 'metal_soft', verts=12, bevel=0))
        parts.append(pipe(f'{p}handle{g}', [(gx, -0.11, 0.24), (gx, -0.18, 0.232), (gx, -0.25, 0.215)], [0.013, 0.015, 0.02], 'wood_dark', 54))
        parts += mug(f'{p}cup{g}', gx, -0.08, 0.052)
    for i in range(3 * groups):
        cx = -W / 2 + 0.085 + i * (W - 0.17) / max(1, 3 * groups - 1)
        parts.append(lathe(f'{p}stack{i}', [(0.024, 0), (0.036, 0.05), (0.032, 0.05), (0.02, 0.012), (0.001, 0.012)], (cx, 0.05 + 0.04 * (-1) ** i, 0.434), ['mug', 'fabric_teal', 'mug'][i % 3], steps=8))
    settle(squash(parts, s, s, s), x, y, z)
    if led:
        place([box(led, (0.025, 0.01, 0.025), (-W / 2 * s + 0.07 * s, -0.163 * s, z + 0.352 * s), 'led_amber', bevel=0)], x, y, 0)
    return parts


def grinder(p, x, y, z, s=1.0, body='plastic_charcoal'):
    parts = [
        slab(f'{p}base', 0.15, 0.2, 0.03, 0.05, (0, 0, 0.015), body, bevel=0.008),
        lathe(f'{p}body', [(0.05, 0.03), (0.052, 0.12), (0.07, 0.16), (0.072, 0.25), (0.05, 0.275)], (0, 0.02, 0), body, steps=12),
        lathe(f'{p}beans', [(0.04, 0.275), (0.06, 0.34)], (0, 0.02, 0), 'coffee', steps=12),
        lathe(f'{p}hopper', [(0.061, 0.34), (0.074, 0.395), (0.06, 0.41), (0.001, 0.415)], (0, 0.02, 0), 'glass_frame', steps=12),
        cyl(f'{p}spout', 0.016, 0.06, (0, -0.06, 0.18), 'metal_soft', verts=8, bevel=0, rot=(1.0, 0, 0)),
    ]
    return settle(squash(parts, s, s, s), x, y, z)
