"""The outdoors kit: cars, houses, street furniture, rooftop and garden pieces, and passers-by for the
world round the office. Each piece is one object, and the game bakes copies of them into a few merged
meshes (src/render/outdoors-bake.js), so a material here is an instruction to that baker:

  c:<key>          a fixed palette colour
  s:<slot>         a colour the scene picks for each copy (wall, roof, paint, coat)
  w:<n>            a window pane in lighting group n
  g:<key>:<t>      a palette colour that also glows once night passes t percent
  ...~<k>          the surface pattern k (see KIND in outdoors-bake.js: siding, shingles, leaves)
  ...-<limb>       a moving part of a walker (legl, legr, arml, armr)

Pieces stand on z = 0 and face -Y, which is +Z in the game; vehicles point along +X.
"""
import os, sys, math, random
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import PALETTE, reset, export, join, soften, require_parts, _srgb_to_linear
import bpy
import bmesh
import numpy as np
from mathutils import Vector, noise
from sculpt import Field, ellipsoid, tube

PIECES = {}
PARTS = []      # what the piece being built has added so far

# Colours the slots and panes wear in a preview render; the game replaces them.
PREVIEW = {'paint': 'out_blue_pale', 'wall': 'wall_cream', 'roof': 'slab_edge', 'trim': 'paper_sheet', 'door': 'fabric_teal',
           'cloth': 'out_orange', 'cloth2': 'wall_cream', 'skin': 'skin_2', 'hair': 'wood_walnut', 'coat': 'out_green', 'legs': 'fabric_slate', 'hat': 'wood_light',
           'leaf': 'leaf', 'leaf2': 'leaf_light', 'flower': 'out_pink'}

IRON = 'metal_dark'
GLASS = 'out_car_glass'
TYRE = 'ink'
LEAF = 's:leaf~11'
WALL = 's:wall~7'
ROOF = 's:roof~8'


def piece(fn):
    PIECES[fn.__name__.rstrip('_')] = fn
    return fn


def M(name):
    slot = name[1:2] == ':'
    full = name if slot else f'c:{name}'
    m = bpy.data.materials.get(full)
    if m:
        return m
    words = name.split('~')[0].split('-')[0].split(':')
    key = words[0] if not slot else 'out_window' if words[0] == 'w' else words[1] if words[0] == 'g' else PREVIEW[words[1]]
    rgb = [_srgb_to_linear(int(PALETTE[key][i:i + 2], 16) / 255) for i in (1, 3, 5)]
    m = bpy.data.materials.new(full)
    m.use_nodes = True
    m.diffuse_color = (*rgb, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*rgb, 1)
    return m


# ---- shapes: each adds to PARTS --------------------------------------------------------------

def link(bm, name, m, loc=(0, 0, 0), smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(M(m))
    o.data.shade_smooth() if smooth else o.data.shade_flat()
    o.location = loc
    PARTS.append(o)
    return o


def add(name, verts, faces, m, bevel=0, seg=1, smooth=False, loc=(0, 0, 0), weld=False):
    me = bpy.data.meshes.new('t')
    me.from_pydata([tuple(v) for v in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    if weld:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = link(bm, name, m, loc, smooth)
    if bevel:
        soften(o, bevel, seg)
    return o


CUBE = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]


def box(w, d, h, x, y, z, m, bevel=0.0, seg=1, rz=0, rx=0, ry=0, skip=None):
    """w along x, d along y, h up; z is the underside before any turn. `skip` leaves one face of CUBE out."""
    v = [(sx * w / 2, sy * d / 2, sz * h / 2) for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
    o = add('box', v, [f for i, f in enumerate(CUBE) if i != skip], m, bevel, seg, loc=(x, y, z + h / 2))
    o.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
    return o


def frustum(w, d, w2, d2, h, x, y, z, m, bevel=0.0, seg=1):
    v = [(sx * a / 2, sy * b / 2, c) for a, b, c in ((w, d, 0), (w2, d2, h)) for sy in (-1, 1) for sx in (-1, 1)]
    return add('frustum', v, CUBE, m, bevel, seg, loc=(x, y, z))


def extrude(pts, w, axis, m, x=0, y=0, z=0, bevel=0.0, seg=1):
    """An outline [(a, z), ...] pushed w along `axis` ('x' or 'y'), centred there."""
    n = len(pts)
    to = (lambda a, b, s: (s, a, b)) if axis == 'x' else (lambda a, b, s: (a, s, b))
    v = [to(a, b, s) for s in (-w / 2, w / 2) for a, b in pts]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return add('extrude', v, f, m, bevel, seg, loc=(x, y, z))


def cyl(r, h, x, y, z, m, n=12, r2=None, axis='z', cap=True):
    r2 = r if r2 is None else r2
    v = [(q * math.cos(2 * math.pi * i / n), q * math.sin(2 * math.pi * i / n), c) for i in range(n) for q, c in ((r, 0), (r2, h))]
    f = [(2 * i, 2 * ((i + 1) % n), 2 * ((i + 1) % n) + 1, 2 * i + 1) for i in range(n)]
    if cap:
        f += [tuple(2 * i for i in reversed(range(n))), tuple(2 * i + 1 for i in range(n))]
    o = add('cyl', v, f, m)
    for p in o.data.polygons:
        p.use_smooth = len(p.vertices) == 4 and n > 4
    o.rotation_euler = {'z': (0, 0, 0), 'y': (math.radians(90), 0, 0), 'x': (0, math.radians(90), 0)}[axis]
    o.location = {'z': (x, y, z), 'y': (x, y + h / 2, z), 'x': (x - h / 2, y, z)}[axis]
    return o


def lathe(profile, x, y, z, m, n=14):
    """A turned shape. The profile starts and ends on the axis, so it closes and faces outward."""
    k = len(profile)
    v = [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), h) for i in range(n) for r, h in profile]
    f = [(i * k + s, (i + 1) % n * k + s, (i + 1) % n * k + s + 1, i * k + s + 1) for i in range(n) for s in range(k - 1)]
    return add('lathe', v, f, m, smooth=True, loc=(x, y, z), weld=True)


def blob(r, x, y, z, m, sx=1, sy=1, sz=1, sub=2, rough=0.0, seed=0, floor=None):
    """A ball with lumps; `floor` flattens everything under that height."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    for v in bm.verts:
        n = v.co.normalized()
        k = r * (1 + rough * noise.noise(n * 2.1 + Vector((seed * 3.7, seed, 0))))
        v.co = Vector((n.x * sx * k, n.y * sy * k, n.z * sz * k))
        if floor is not None:
            v.co.z = max(v.co.z, floor - z)
    return link(bm, 'blob', m, (x, y, z))


def bar(p, q, r, m, n=6):
    """A round bar from p to q."""
    p, q = Vector(p), Vector(q)
    o = cyl(r, (q - p).length, 0, 0, 0, m, n=n)
    o.rotation_euler = Vector((0, 0, 1)).rotation_difference(q - p).to_euler('XYZ')
    o.location = p
    return o


def ring(R, r, x, y, z, m, axis='z', n=20, k=8, a0=0, a1=360):
    full = a1 - a0 >= 360
    steps = n if full else n + 1
    v = []
    for i in range(steps):
        a = math.radians(a0 + (a1 - a0) * i / n)
        for j in range(k):
            b = 2 * math.pi * j / k
            c = R + r * math.cos(b)
            v.append((c * math.cos(a), c * math.sin(a), r * math.sin(b)))
    f = [(i * k + j, (i + 1) % steps * k + j, (i + 1) % steps * k + (j + 1) % k, i * k + (j + 1) % k) for i in range(n) for j in range(k)]
    if not full:
        f += [tuple(range(k)), tuple((steps - 1) * k + j for j in reversed(range(k)))]
    o = add('ring', v, f, m, smooth=True, loc=(x, y, z))
    o.rotation_euler = {'z': (0, 0, 0), 'y': (math.radians(90), 0, 0), 'x': (0, math.radians(90), 0)}[axis]
    return o


def polar(r, deg):
    return r * math.cos(math.radians(deg)), r * math.sin(math.radians(deg))


# ---- vehicles ---------------------------------------------------------------------------------

def wheels(xs, half, r=0.2, w=0.16):
    for x in xs:
        for s in (-1, 1):
            cyl(r, w, x, s * (half - w / 2 + 0.01), r, TYRE, n=12, axis='y')
            cyl(r * 0.58, 0.02, x, s * (half + 0.02), r, 'metal_soft', n=8, axis='y')


def body(L, W, z0, z1, wheel_xs, m, nose=0.06, tail=0.05, hood=None):
    """A side outline with wheel arches, pushed across the car and softened."""
    pts = [(-L / 2 + tail, z0)]
    for cx in sorted(wheel_xs):
        a = [polar(0.25, 180 - 30 * i) for i in range(1, 6)]
        pts += [(cx - 0.25, z0)] + [(cx + p, 0.17 + q) for p, q in a] + [(cx + 0.25, z0)]
    h = hood or z1
    pts += [(L / 2 - nose, z0), (L / 2, z0 + 0.1), (L / 2, h - 0.1), (L / 2 - 0.08, h)]
    if hood:
        pts += [(L / 2 - 0.52, z1)]
    pts += [(-L / 2 + 0.06, z1), (-L / 2, z1 - 0.1), (-L / 2, z0 + 0.1)]
    return extrude(pts, W, 'y', m, bevel=0.045, seg=2)


def cabin(x0, x1, x0t, x1t, W, z0, z1, m, pillars=()):
    """A glasshouse with a painted roof and pillars. x0..x1 at the belt line, x0t..x1t at the roof."""
    t = 0.07
    v = [(x0, -W / 2, z0), (x1, -W / 2, z0), (x1, W / 2, z0), (x0, W / 2, z0),
         (x0t, -W / 2 + t, z1), (x1t, -W / 2 + t, z1), (x1t, W / 2 - t, z1), (x0t, W / 2 - t, z1)]
    add('glass', v, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], GLASS)
    box(x1t - x0t + 0.08, W - 2 * t + 0.07, 0.07, (x0t + x1t) / 2, 0, z1 - 0.01, m, 0.03, 2)
    for a, b in ((x0, x0t), (x1, x1t), *pillars):
        for s in (-1, 1):
            bar((a, s * (W / 2 - 0.005), z0), (b, s * (W / 2 - t), z1), 0.032, m, n=5)


def windscreen(x0, x1, x1t, half, z0, z1):
    """A cab's front glass and side windows, open at the back where the body meets it."""
    v = [(x0, -half, z0), (x1, -half, z0), (x1, half, z0), (x0, half, z0),
         (x0, -half + 0.04, z1), (x1t, -half + 0.04, z1), (x1t, half - 0.04, z1), (x0, half - 0.04, z1)]
    add('glass', v, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], GLASS)


def car_ends(L, W, z, z0, plate=True, bumper=True):
    for s in (-1, 1):
        box(0.05, 0.2, 0.11, L / 2 - 0.005, s * (W / 2 - 0.18), z, 'g:out_headlight:25', 0.02)
        box(0.05, 0.2, 0.09, -L / 2 + 0.005, s * (W / 2 - 0.16), z + 0.02, 'g:led_red:25', 0.02)
    box(0.06, W - 0.62, 0.07, L / 2 - 0.01, 0, z - 0.02, IRON, 0.015)
    if plate:
        box(0.03, 0.3, 0.09, L / 2 + 0.005, 0, z - 0.15, 'paper_sheet')
        box(0.03, 0.3, 0.09, -L / 2 - 0.005, 0, z - 0.08, 'paper_sheet')
    if bumper:
        for s in (-1, 1):
            box(0.1, W - 0.06, 0.09, s * (L / 2 - 0.01), 0, z0, 'out_steel', 0.03)


def mirrors(x, W, z, m='s:paint', h=0.07):
    for s in (-1, 1):
        box(0.07, 0.1, h, x, s * (W / 2 + 0.03), z, m, 0.02)


@piece
def car_hatch():
    L, W = 2.0, 1.0
    body(L, W, 0.16, 0.6, (-0.6, 0.62), 's:paint', hood=0.54)
    cabin(-0.86, 0.46, -0.7, 0.14, W - 0.06, 0.58, 0.98, 's:paint', pillars=((-0.2, -0.18),))
    wheels((-0.6, 0.62), W / 2)
    car_ends(L, W, 0.38, 0.16)
    mirrors(0.36, W, 0.62)


@piece
def car_sedan():
    L, W = 2.2, 1.02
    body(L, W, 0.16, 0.56, (-0.68, 0.7), 's:paint', hood=0.52)
    cabin(-0.74, 0.5, -0.46, 0.16, W - 0.06, 0.54, 0.92, 's:paint', pillars=((-0.14, -0.14),))
    wheels((-0.68, 0.7), W / 2)
    car_ends(L, W, 0.36, 0.16)
    mirrors(0.4, W, 0.58)
    for x in (-0.3, 0.02):
        box(0.03, 0.66, 0.03, x, 0, 0.975, 'glass_frame')


@piece
def car_van():
    L, W = 2.2, 1.04
    body(L, W, 0.17, 0.66, (-0.66, 0.68), 's:paint', hood=0.62)
    extrude([(-1.08, 0.62), (0.34, 0.62), (0.26, 1.24), (-1.06, 1.24)], W - 0.03, 'y', 's:paint', bevel=0.05, seg=2)
    windscreen(0.28, 0.74, 0.4, 0.46, 0.64, 1.16)
    box(0.22, 0.88, 0.05, 0.32, 0, 1.15, 's:paint', 0.02)
    for s in (-1, 1):
        bar((0.75, s * 0.47, 0.64), (0.41, s * 0.43, 1.17), 0.035, 's:paint', n=5)
        box(0.9, 0.02, 0.2, -0.44, s * (W / 2 - 0.005), 0.8, 's:cloth')
    mirrors(0.56, W, 0.72, IRON, 0.12)
    wheels((-0.66, 0.68), W / 2)
    car_ends(L, W, 0.42, 0.17)
    box(0.9, 0.7, 0.05, -0.5, 0, 1.235, 'glass_frame', 0.015)


@piece
def car_pickup():
    L, W = 2.2, 1.04
    body(L, W, 0.2, 0.62, (-0.66, 0.68), 's:paint', hood=0.6)
    cabin(-0.12, 0.52, -0.06, 0.2, W - 0.06, 0.6, 1.02, 's:paint')
    box(0.82, 0.8, 0.02, -0.62, 0, 0.615, IRON)
    for s in (-1, 1):
        box(0.92, 0.07, 0.1, -0.6, s * (W / 2 - 0.05), 0.6, 's:paint', 0.02)
    box(0.07, W - 0.06, 0.1, -1.04, 0, 0.6, 's:paint', 0.02)
    box(0.34, 0.44, 0.26, -0.7, 0.12, 0.62, 'cardboard', 0.02)
    box(0.26, 0.3, 0.2, -0.36, -0.2, 0.62, 'floor_wood_dark', 0.02)
    wheels((-0.66, 0.68), W / 2, r=0.22)
    car_ends(L, W, 0.4, 0.19)


@piece
def shuttle():
    """The campus bus."""
    L, W = 3.6, 1.2
    body(L, W, 0.2, 0.74, (-1.15, 1.1), 's:paint', hood=0.72)
    extrude([(-1.78, 0.7), (1.72, 0.7), (1.52, 1.42), (-1.74, 1.42)], W - 0.02, 'y', 's:cloth2', bevel=0.09, seg=2)
    for s in (-1, 1):
        for i in range(5):
            box(0.5, 0.03, 0.36, -1.36 + i * 0.6, s * (W / 2 - 0.005), 0.84, f'w:{i}')
    extrude([(0, 0), (0.05, 0), (-0.09, 0.44), (-0.14, 0.44)], W - 0.24, 'y', GLASS, x=1.69, z=0.86)
    box(0.04, 0.7, 0.13, 1.54, 0, 1.26, 'g:led_amber:20')
    wheels((-1.15, 1.1), W / 2, r=0.23)
    car_ends(L, W, 0.42, 0.2, plate=False, bumper=False)
    box(1.1, 0.7, 0.1, -0.7, 0, 1.415, 'metal_soft', 0.03)
    box(L - 0.3, W + 0.02, 0.07, -0.02, 0, 0.62, 's:cloth')


@piece
def foodtruck():
    L, W = 2.6, 1.2
    body(L, W, 0.2, 0.6, (-0.8, 0.86), 's:cloth', hood=0.58)
    extrude([(-1.28, 0.56), (0.62, 0.56), (0.62, 1.62), (-1.28, 1.62)], W - 0.02, 'y', 's:cloth2', bevel=0.07, seg=2)
    windscreen(0.58, 1.12, 0.84, 0.52, 0.58, 1.26)
    box(0.34, 1.04, 0.06, 0.74, 0, 1.25, 's:cloth', 0.02)
    box(1.3, 0.03, 0.55, -0.38, -W / 2, 0.86, 'g:lamp_warm:15')
    box(1.4, 0.26, 0.05, -0.38, -W / 2 - 0.12, 0.8, 'paper_sheet')
    for i in range(6):
        box(0.25, 0.6, 0.03, -1.0 + i * 0.25, -W / 2 - 0.27, 1.38, 's:cloth' if i % 2 else 's:trim', rx=20)
    wheels((-0.8, 0.86), W / 2, r=0.22)
    car_ends(L, W, 0.38, 0.2, plate=False, bumper=False)
    box(0.5, 0.4, 0.2, -0.7, 0, 1.615, 'metal_soft', 0.03)
    lathe([(0, 0), (0.3, 0.02), (0.34, 0.14), (0.26, 0.3), (0, 0.36)], 0.05, 0, 1.61, 'gold', n=12)


# ---- houses -----------------------------------------------------------------------------------

SIDE = {'-y': (0, -1), '+y': (0, 1), '-x': (-1, 0), '+x': (1, 0)}
BACK = {'-y': 3, '+y': 2, '-x': 5, '+x': 4}      # the face of CUBE that lies on the wall


def on_wall(x, y, face, along, w, h, z, depth, m):
    """A box standing `depth` out of a wall, `along` its length from (x, y), with no face against it."""
    nx, ny = SIDE[face]
    if nx == 0:
        return box(w, depth, h, x + along, y + ny * depth / 2, z, m, skip=BACK[face])
    return box(depth, w, h, x + nx * depth / 2, y + along, z, m, skip=BACK[face])


def win(x, y, z, w, h, face='-y', grp=0, shutters=False, sill=True, flowers=False, cross=True):
    """A window centred on the wall point (x, y), with its foot at z."""
    on_wall(x, y, face, 0, w + 0.14, h + 0.14, z - 0.07, 0.05, 's:trim')
    on_wall(x, y, face, 0, w, h, z, 0.065, f'w:{grp}')
    if cross:
        on_wall(x, y, face, 0, 0.035, h - 0.01, z + 0.005, 0.08, 's:trim')
        on_wall(x, y, face, 0, w - 0.01, 0.035, z + h * 0.55, 0.075, 's:trim')
    if sill:
        on_wall(x, y, face, 0, w + 0.24, 0.06, z - 0.12, 0.13, 's:trim')
    if shutters:
        for s in (-1, 1):
            on_wall(x, y, face, s * (w / 2 + 0.2), 0.22, h + 0.1, z - 0.05, 0.055, 's:door')
    if flowers:
        on_wall(x, y, face, 0, w + 0.1, 0.15, z - 0.27, 0.2, 'wood_dark')
        nx, ny = SIDE[face]
        for i in range(4):
            a = (i - 1.5) * w / 3.6
            blob(0.1, x + nx * 0.12 + (a if nx == 0 else 0), y + ny * 0.12 + (a if ny == 0 else 0), z - 0.08,
                 's:flower' if i % 2 else 's:leaf', sub=1, rough=0.3, seed=i)


def gable(w, d, z, rise, over, axis, x=0, y=0, m=ROOF, courses=5, end_over=None, wall=WALL, trim='s:trim'):
    """A gable roof of overlapping shingle courses. The ridge runs along `axis`; w is the span along the
    ridge and d the span across it. The wall triangles under it are filled in."""
    eo = over if end_over is None else end_over
    half, slope = d / 2 + over, rise / (d / 2)
    low = z - over * slope
    ln = math.hypot(half, half * slope)
    ang = math.degrees(math.atan(slope))

    def slab(along, across, h, a, zz, mm, s, tip=0, e=0):
        if axis == 'x':
            return box(along, across, h, x + e, y + a, zz, mm, rx=-s * (ang - tip))
        return box(across, along, h, x + a, y + e, zz, mm, ry=s * (ang - tip))

    for s in (-1, 1):
        for i in range(courses):
            t = (i + 0.5) / courses
            slab(w + 2 * eo, ln / courses * 1.12, 0.07, s * half * (1 - t), low + half * slope * t + 0.015, m, s, tip=3)
        for e in (-1, 1):
            slab(0.06, ln, 0.15, s * half * 0.5, low + half * slope * 0.5 - 0.09, trim, s, e=e * (w / 2 + eo - 0.02))
    a, b = w + 2 * eo + 0.04, 0.2
    box(a if axis == 'x' else b, b if axis == 'x' else a, 0.07, x, y, z + rise + 0.05, m, 0.02)
    extrude([(-d / 2, z), (d / 2, z), (0, z + rise)], w, axis, wall, x, y)


def corners(w, d, h, x=0, y=0, z=0):
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(0.14, 0.14, h - 0.01, x + sx * (w / 2 - 0.045), y + sy * (d / 2 - 0.045), z, 's:trim')


def door(x, y, z, w=0.72, h=1.55, face='-y'):
    s = SIDE[face][1]
    on_wall(x, y, face, 0, w + 0.2, h + 0.1, z, 0.06, 's:trim')
    on_wall(x, y, face, 0, w, h, z + 0.001, 0.085, 's:door')
    on_wall(x, y, face, 0, w * 0.5, 0.3, z + h - 0.45, 0.095, 'w:1')
    blob(0.035, x + w * 0.35, y + s * 0.1, z + h * 0.45, 'gold', sub=1)
    on_wall(x, y, face, w / 2 + 0.25, 0.12, 0.2, z + 1.25, 0.1, 'g:lamp_warm:20')


def chimney(x, y, z, h):
    box(0.46, 0.46, h, x, y, z, 'out_brick_red~6')
    box(0.58, 0.58, 0.1, x, y, z + h, 'floor_tile_alt')
    for s in (-1, 1):
        cyl(0.09, 0.2, x + s * 0.12, y, z + h + 0.1, 'pot_terracotta', n=8)


def bush(r, x, y, seed, sub=2):
    return blob(r, x, y, r * 0.7, LEAF, sub=sub, rough=0.35, seed=seed, floor=0)


@piece
def house_a():
    """Two storeys under a long gable, with a cross gable and a full-width porch."""
    w, d, h = 5.2, 3.8, 4.0
    f = -d / 2
    box(w + 0.1, d + 0.1, 0.3, 0, 0, 0, 'floor_concrete_dark')
    box(w, d, h - 0.3, 0, 0, 0.3, WALL)
    corners(w, d, h - 0.3, 0, 0, 0.3)
    gable(w, d, h, 1.5, 0.3, 'x')
    gable(d / 2 + 0.45, 2.1, h, 1.05, 0.22, 'y', x=-1.25, y=-d / 4 - 0.2, courses=3, end_over=0.12)
    box(2.1, 0.45, h - 2.3, -1.25, f - 0.2, 2.3, WALL)
    win(-1.25, f - 0.425, 2.65, 1.2, 0.95, grp=0, flowers=True)
    win(0.55, f, 2.65, 0.7, 0.95, grp=1, shutters=True)
    win(1.85, f, 2.65, 0.7, 0.95, grp=2, shutters=True)
    win(-1.5, f, 0.85, 1.3, 1.05, grp=3)
    win(1.7, f, 0.85, 1.1, 1.05, grp=4)
    door(0.25, f, 0.3)
    # Porch: deck, posts, rail and a shallow roof.
    box(w - 0.2, 1.05, 0.29, 0, f - 0.575, 0, 'wall_trim~4')
    for x in (-2.35, -0.55, 1.05, 2.35):
        box(0.13, 0.13, 1.75, x, f - 1.0, 0.28, 's:trim')
    for a, b in ((-2.35, -0.55), (1.05, 2.35)):
        box(b - a, 0.05, 0.06, (a + b) / 2, f - 1.0, 0.85, 's:trim')
        n = int((b - a) / 0.3)
        for i in range(1, n):
            box(0.04, 0.04, 0.56, a + (b - a) * i / n, f - 1.0, 0.285, 's:trim')
    box(w, 0.1, 0.14, 0, f - 1.0, 2.02, 's:trim')
    for i in range(3):
        box(w + 0.2, 0.52, 0.07, 0, f - 0.22 - i * 0.4, 2.36 - i * 0.12, ROOF, rx=13)
    for i in range(2):
        box(1.2, 0.28 * (2 - i), 0.14, 0.25, f - 1.1 - 0.14 * (2 - i), 0.14 * i, 'floor_tile_alt')
    for x in (-1.6, 0.0, 1.6):
        win(x, -f, 2.65, 0.75, 0.9, '+y', grp=5)
    win(-1.4, -f, 1.0, 1.1, 0.95, '+y', grp=0)
    door(1.2, -f, 0.3, face='+y')
    for s, fc in ((1, '+x'), (-1, '-x')):
        for i, yy in enumerate((-0.9, 0.9)):
            win(s * w / 2, yy, 2.65, 0.75, 0.95, fc, grp=1 + i, shutters=i == 0)
            win(s * w / 2, yy, 0.95, 0.85, 1.0, fc, grp=4 + i)
        win(s * w / 2, 0, h + 0.35, 0.5, 0.55, fc, grp=3, cross=False)
    chimney(1.7, 0.75, h + 0.5, 1.45)
    bush(0.42, -2.0, f - 1.45, 2)
    bush(0.36, 2.0, f - 1.45, 5)
    bush(0.3, 1.45, f - 1.45, 7, 1)


@piece
def house_b():
    """An L plan: a tall gabled wing with a bay window beside a lower hall."""
    box(2.7, 4.2, 4.1, -1.25, 0, 0, WALL)
    corners(2.7, 4.2, 4.1, -1.25, 0)
    gable(4.2, 2.7, 4.1, 1.5, 0.28, 'y', x=-1.25, y=0, end_over=0.22)
    box(2.9, 3.0, 2.2, 1.5, 0.4, 0, WALL)
    corners(2.9, 3.0, 2.2, 1.5, 0.4)
    gable(2.9, 3.0, 2.2, 1.2, 0.28, 'x', x=1.5, y=0.4, courses=4)
    # Bay window.
    bay = [(-0.95, 0.05), (-0.6, -0.5), (0.6, -0.5), (0.95, 0.05)]
    faces = [(0, 1, 2, 3), (7, 6, 5, 4)] + [(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]
    add('bay', [(x - 1.25, y - 2.1, z) for z in (0.0, 2.05) for x, y in bay], faces, WALL)
    add('bayroof', [(x * 1.18 - 1.25, y * 1.25 - 2.1, 2.05) for x, y in bay] + [(x * 0.5 - 1.25, y * 0.1 - 2.1, 2.5) for x, y in bay], faces, ROOF)
    win(-1.25, -2.6, 0.8, 0.95, 1.0, grp=0)
    win(-1.25, -2.1, 2.85, 1.1, 0.95, grp=1, shutters=True)
    win(-1.25, -2.1, 4.45, 0.45, 0.45, grp=2, cross=False)
    door(0.75, -1.1, 0.12)
    win(2.05, -1.1, 0.8, 1.0, 0.95, grp=3, flowers=True)
    box(1.3, 0.9, 0.12, 0.75, -1.55, 0, 'floor_tile_alt')
    for x in (0.2, 1.3):
        box(0.12, 0.12, 1.75, x, -1.92, 0.11, 's:trim')
    box(1.4, 1.0, 0.1, 0.75, -1.55, 1.85, 's:trim', 0.02)
    for i in range(2):
        box(1.5, 0.55, 0.07, 0.75, -1.35 - i * 0.42, 2.06 - i * 0.12, ROOF, rx=14)
    for yy in (-1.1, 0.9):
        win(-2.6, yy, 2.85, 0.75, 0.95, '-x', grp=4)
        win(-2.6, yy, 0.9, 0.85, 1.0, '-x', grp=5)
    win(0.1, -1.5, 2.95, 0.7, 0.85, '+x', grp=2)
    win(0.1, 1.4, 3.1, 0.6, 0.7, '+x', grp=3)
    for yy in (-0.3, 1.1):
        win(2.95, yy, 0.85, 0.8, 0.95, '+x', grp=1)
    for x in (-1.9, -0.6):
        win(x, 2.1, 2.85, 0.7, 0.95, '+y', grp=0)
        win(x, 2.1, 0.9, 0.7, 0.95, '+y', grp=3)
    win(1.6, 1.9, 0.85, 1.2, 0.95, '+y', grp=2)
    chimney(2.3, 0.9, 2.6, 1.5)
    bush(0.36, -2.35, -2.45, 11)
    bush(0.36, -0.2, -2.45, 12)
    bush(0.3, 2.75, -1.45, 14, 1)


@piece
def house_c():
    """A bungalow: a wide low hip roof with deep eaves, a dormer and a brick base."""
    w, d, h = 5.6, 3.9, 2.2
    f = -d / 2
    box(w, d, h, 0, 0, 0, WALL)
    box(w + 0.08, d + 0.08, 0.7, 0, 0, 0, 'out_brick~6')
    box(w + 0.16, d + 0.16, 0.07, 0, 0, 0.7, 'floor_tile_alt')
    n, W, D, rise = 6, w + 1.0, d + 1.0, 1.55
    for i in range(n):
        a, b = D * i / n, D * (i + 1.12) / n
        frustum(W - a * 0.98, D - a * 0.98, max(0.5, W - b * 0.98), max(0.06, D - b * 0.98), rise / n * 1.12, 0, 0, h + rise * i / n + 0.02 * (i % 2), ROOF)
    box(W - 0.02, D - 0.02, 0.1, 0, 0, h - 0.08, 's:trim')
    box(w - d + 0.55, 0.18, 0.08, 0, 0, h + rise - 0.02, ROOF, 0.02)
    # Dormer.
    box(1.3, 1.2, 0.85, -1.0, f + 0.75, h + 0.35, WALL)
    gable(1.4, 1.3, h + 1.2, 0.5, 0.16, 'y', x=-1.0, y=f + 0.85, courses=3, end_over=0.1)
    win(-1.0, f + 0.15, h + 0.55, 0.75, 0.55, grp=0)
    door(0.35, f, 0.1)
    win(-1.5, f, 0.95, 1.5, 0.95, grp=1)
    win(1.8, f, 0.95, 1.1, 0.95, grp=2, shutters=True)
    box(2.2, 1.0, 0.12, 0.35, f - 0.52, 0, 'floor_tile_alt')
    for x in (-0.55, 1.25):
        frustum(0.34, 0.34, 0.24, 0.24, 0.8, x, f - 0.8, 0.11, 'out_brick~6')
        box(0.18, 0.18, 1.2, x, f - 0.8, 0.9, 's:trim')
    box(2.3, 1.1, 0.12, 0.35, f - 0.55, 2.03, 's:trim')
    gable(1.1, 2.3, 2.16, 0.55, 0.12, 'y', x=0.35, y=f - 0.5, courses=3, end_over=0.1)
    for s, fc in ((1, '+x'), (-1, '-x')):
        for i, yy in enumerate((-0.95, 0.95)):
            win(s * w / 2, yy, 0.95, 0.9, 0.9, fc, grp=3 + i)
    for x in (-1.6, 0.2, 1.8):
        win(x, -f, 0.95, 0.9, 0.9, '+y', grp=5)
    chimney(1.9, 0.6, h + 0.55, 1.35)
    bush(0.34, -2.4, f - 0.42, 21)
    bush(0.3, -1.7, f - 0.42, 22, 1)
    bush(0.34, 2.5, f - 0.42, 23)


# ---- gardens ----------------------------------------------------------------------------------

@piece
def shed():
    box(1.7, 1.3, 1.35, 0, 0, 0, WALL)
    corners(1.7, 1.3, 1.35)
    gable(1.7, 1.3, 1.35, 0.5, 0.14, 'x', courses=3)
    on_wall(0, -0.65, '-y', -0.25, 0.66, 1.1, 0.05, 0.05, 's:door')
    for a in (-1, 1):
        on_wall(0, -0.65, '-y', -0.25 + a * 0.31, 0.05, 1.09, 0.055, 0.07, 's:trim')
    box(0.85, 0.05, 0.07, -0.25, -0.7, 0.55, 's:trim', ry=52)
    win(0.5, -0.65, 0.65, 0.4, 0.4, grp=0)
    cyl(0.16, 0.3, 0.55, -0.85, 0, 'pot_terracotta', n=10, r2=0.2)
    blob(0.2, 0.55, -0.85, 0.42, LEAF, sub=1, rough=0.3, seed=3)


@piece
def swing():
    for x in (-0.95, 0.95):
        for s in (-1, 1):
            bar((x, s * 0.5, 0), (x, 0, 1.6), 0.045, 'out_red')
    bar((-1.05, 0, 1.6), (1.05, 0, 1.6), 0.05, 'out_red')
    for x, a in ((-0.42, 0.25), (0.42, -0.1)):
        for s in (-1, 1):
            bar((x + s * 0.16, 0, 1.58), (x + s * 0.16, a, 0.42), 0.012, 'out_grille', n=4)
        box(0.4, 0.2, 0.05, x, a, 0.39, 'gold')


@piece
def washing():
    for x in (-1.3, 1.3):
        bar((x, 0, 0), (x, 0, 1.45), 0.04, 'floor_tile_alt')
        bar((x, -0.35, 1.38), (x, 0.35, 1.38), 0.03, 'floor_tile_alt')
    for y in (-0.3, 0.3):
        bar((-1.3, y, 1.38), (1.3, y, 1.38), 0.008, 'paper_sheet', n=3)
    for i, (x, w, h, m) in enumerate(((-0.85, 0.5, 0.75, 'paper_sheet'), (-0.2, 0.42, 0.5, 's:cloth'), (0.32, 0.36, 0.55, 'out_blue_pale'), (0.86, 0.5, 0.7, 'out_yellow'))):
        box(w, 0.025, h, x, -0.3, 1.38 - h, m, rx=(-1) ** i * 4)
    for x, w, h, m in ((-0.5, 0.7, 0.8, 'out_steel'), (0.5, 0.5, 0.5, 'blush')):
        box(w, 0.025, h, x, 0.3, 1.38 - h, m, rx=3)


@piece
def bbq():
    for x, y in ((-0.14, 0.1), (0.14, 0.1), (0, -0.16)):
        cyl(0.03, 0.5, x, y, 0, IRON, n=5)
    lathe([(0, 0.42), (0.18, 0.44), (0.28, 0.56), (0.3, 0.66), (0.27, 0.78), (0.14, 0.88), (0, 0.9)], 0, 0, 0, 'out_grille', n=14)
    box(0.12, 0.04, 0.05, 0, 0, 0.895, IRON)
    box(0.32, 0.24, 0.03, 0.42, 0, 0.6, 'cardboard')


@piece
def pool():
    cyl(0.96, 0.18, 0, 0, 0, 'water~5', n=20)
    ring(1.0, 0.1, 0, 0, 0.1, 's:cloth', n=20, k=6)
    ring(1.0, 0.09, 0, 0, 0.26, 'paper_sheet', n=20, k=6)
    ring(0.2, 0.07, 0.35, 0.25, 0.2, 'gold', n=10, k=5)


@piece
def vegbed():
    for y in (-0.42, 0.42):
        box(1.97, 0.07, 0.24, 0, y, 0, 'floor_wood_dark~4')
    for x in (-0.95, 0.95):
        box(0.07, 0.77, 0.24, x, 0, 0, 'floor_wood_dark~4')
    box(1.83, 0.77, 0.18, 0, 0, 0, 'wood_walnut')
    for i in range(6):
        blob(0.12, -0.78 + i * 0.31, -0.2, 0.24, 'leaf_light' if i % 2 else 'leaf', sub=1, rough=0.4, seed=i, sz=0.9)
        blob(0.1, -0.78 + i * 0.31, 0.2, 0.24, 'out_red', sub=1, rough=0.4, seed=i, sz=0.7)


@piece
def parasol():
    cyl(0.03, 1.75, 0, 0, 0, 'pot_cream', n=6)
    n, r = 8, 0.95
    for i in range(n):
        (ax, ay), (bx, by) = polar(r, 360 * i / n), polar(r, 360 * (i + 1) / n)
        v = [(0, 0, 1.78), (ax, ay, 1.4), (bx, by, 1.4), (0, 0, 1.7), (ax, ay, 1.32), (bx, by, 1.32)]
        add('cloth', v, [(0, 1, 2), (1, 4, 5, 2), (3, 5, 4), (0, 3, 4, 1), (0, 2, 5, 3)], 's:cloth' if i % 2 else 's:cloth2')
    blob(0.05, 0, 0, 1.8, 'gold', sub=1)
    cyl(0.42, 0.05, 0, 0, 0.6, 'wood_light', n=14)
    cyl(0.2, 0.04, 0, 0, 0, IRON, n=10)
    for a in (40, 160, 280):
        (x, y), (bx, by) = polar(0.72, a), polar(0.88, a)
        box(0.34, 0.34, 0.05, x, y, 0.36, 's:cloth', 0.015, rz=a)
        box(0.05, 0.34, 0.32, bx, by, 0.4, 's:cloth', 0.015, rz=a)
        for s in (-1, 1):
            cyl(0.018, 0.365, x + s * 0.11, y, 0, IRON, n=4)


@piece
def doghouse():
    box(0.62, 0.74, 0.5, 0, 0, 0, 'out_red')
    gable(0.74, 0.62, 0.5, 0.3, 0.08, 'y', courses=2, m='wall_cream', wall='out_red', trim='paper_sheet')
    box(0.3, 0.02, 0.36, 0, -0.375, 0, 'plastic_charcoal')
    lathe([(0, 0), (0.1, 0), (0.13, 0.08), (0.1, 0.08), (0.08, 0.04), (0, 0.04)], 0.5, -0.45, 0, 'out_blue_pale', n=10)


@piece
def shrub():
    blob(0.42, 0, 0, 0.3, LEAF, sub=2, rough=0.4, seed=1, floor=0)
    blob(0.3, 0.34, 0.1, 0.2, LEAF, sub=2, rough=0.4, seed=4, floor=0)


@piece
def shrub_bloom():
    blob(0.42, 0, 0, 0.28, LEAF, sub=2, rough=0.4, seed=8, floor=0)
    rnd = random.Random(4)
    for i in range(11):
        a, t = rnd.uniform(0, 6.28), rnd.uniform(0.15, 1.3)
        blob(0.065, 0.43 * math.sin(t) * math.cos(a), 0.43 * math.sin(t) * math.sin(a), 0.28 + 0.4 * math.cos(t), 's:flower', sub=1)


@piece
def flowers():
    rnd = random.Random(9)
    blob(0.4, 0, 0, 0.02, LEAF, sx=1.5, sz=0.42, sub=2, rough=0.4, seed=6, floor=0)
    for i in range(14):
        x, y = rnd.uniform(-0.5, 0.5), rnd.uniform(-0.3, 0.3)
        blob(0.062, x, y, 0.2 - 0.18 * (x * x + y * y) + rnd.uniform(0, 0.05), ('s:flower', 'flame_core', 'paper_sheet')[i % 3], sub=1)


@piece
def greenhouse():
    """A small glasshouse with tomatoes inside, for gardens and roofs."""
    w, d = 1.5, 1.1
    box(w, d, 0.28, 0, 0, 0, 'out_brick~6')
    for y in (-0.36, 0.36):
        box(1.3, 0.2, 0.16, 0, y, 0.28, 'wood_walnut')
        for i in range(4):
            blob(0.15, -0.5 + i * 0.33, y, 0.55, 'leaf' if i % 2 else 'leaf_light', sub=1, rough=0.4, seed=i, sz=1.3)
            blob(0.04, -0.5 + i * 0.33, y * 0.6, 0.55, 'out_red', sub=1)
    for x in (-0.75, -0.25, 0.25, 0.75):
        for s in (-1, 1):
            bar((x, s * d / 2, 0.28), (x, s * d / 2, 0.95), 0.022, 's:trim', 4)
            bar((x, s * d / 2, 0.95), (x, 0, 1.35), 0.022, 's:trim', 4)
    for y, z in ((-d / 2, 0.95), (d / 2, 0.95), (0, 1.35)):
        bar((-0.77, y, z), (0.77, y, z), 0.025, 's:trim', 4)
    for s in (-1, 1):
        add('pane', [(-0.75, 0, 1.34), (0.75, 0, 1.34), (0.75, s * d / 2, 0.94), (-0.75, s * d / 2, 0.94), (-0.75, 0, 1.31), (0.75, 0, 1.31), (0.75, s * (d / 2 - 0.02), 0.92), (-0.75, s * (d / 2 - 0.02), 0.92)],
            [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], 'glass')


def trunk(tris, *limbs):
    """Tapered limbs blended into one trunk. A limb is (points, radii)."""
    pts = np.array([p for q, _ in limbs for p in q])
    F = Field(tuple(pts.min(0) - 0.08), tuple(pts.max(0) + 0.08), 0.007)
    for q, radii in limbs:
        F.add(tube(q, radii, 0.012), 0.012)
    PARTS.append(F.mesh('trunk', tris, M('wood_dark'), soft=2))


def crown(tris, balls, m=LEAF, crease=0.012):
    """Foliage as a few big smooth masses (centre, radius, height over width) that meet in a clean crease.
    A fourth number melts a mass into the ones before it over that distance instead."""
    c, r = np.array([b[0] for b in balls]), np.array([[b[1], b[1], b[1] * b[2]] for b in balls])
    F = Field(tuple((c - r).min(0) - 0.04), tuple((c + r).max(0) + 0.04), 0.01)
    for at, size, tall, *melt in balls:
        F.add(ellipsoid(at, (size, size, size * tall)), melt[0] if melt else crease)
    PARTS.append(F.mesh('crown', tris, M(m), soft=1.5))


# The trees are one metre tall, and the scene scales them.

@piece
def tree_a():
    """A round, spreading shade tree."""
    trunk(120, ([(0, 0, 0.0), (0.005, 0, 0.2), (0, 0, 0.45)], [0.052, 0.036, 0.03]),
          ([(0, 0, 0.27), (0.12, 0.02, 0.44)], [0.024, 0.016]), ([(0, 0, 0.3), (-0.12, -0.03, 0.46)], [0.024, 0.016]))
    crown(520, [((0.0, 0.01, 0.75), 0.25, 0.9), ((0.2, -0.07, 0.55), 0.19, 0.84), ((-0.2, -0.02, 0.58), 0.18, 0.84), ((0.02, 0.2, 0.56), 0.18, 0.84)])


@piece
def tree_b():
    """A tall street tree: one teardrop of foliage, widest low down, with a smaller mass part-way up one side."""
    trunk(90, ([(0, 0, 0.0), (0.012, 0, 0.2), (-0.004, 0, 0.42)], [0.045, 0.031, 0.027]))
    crown(420, [((0, 0, 0.5), 0.265, 0.86), ((-0.005, 0, 0.76), 0.175, 1.3, 0.16), ((0.14, -0.1, 0.66), 0.165, 0.92)])


@piece
def tree_c():
    """An open tree: three clumps on separate branches."""
    trunk(180, ([(0.02, 0, 0.0), (-0.01, 0, 0.22), (0.02, 0, 0.5)], [0.04, 0.028, 0.02]),
          ([(0, 0, 0.26), (-0.15, 0.03, 0.5)], [0.022, 0.013]), ([(0.005, 0, 0.32), (0.16, -0.04, 0.54)], [0.02, 0.013]))
    crown(400, [((-0.2, 0.05, 0.6), 0.17, 0.86), ((-0.12, -0.1, 0.68), 0.135, 0.86)])
    crown(400, [((0.19, -0.06, 0.62), 0.165, 0.86), ((0.13, 0.11, 0.55), 0.135, 0.86)])
    crown(400, [((0.01, 0.0, 0.84), 0.185, 0.86), ((-0.04, 0.1, 0.72), 0.13, 0.86)], 's:leaf2~11')


@piece
def tree_lo():
    """A light tree for the Low setting and the far rows: one metre tall, scaled by the scene."""
    cyl(0.045, 0.4, 0, 0, 0, 'wood_dark', n=6, r2=0.03, cap=False)
    blob(0.3, 0, 0, 0.64, LEAF, sub=2, rough=0.35, seed=3, sz=0.95)
    blob(0.2, 0.18, 0.08, 0.52, LEAF, sub=1, rough=0.35, seed=5)
    blob(0.19, -0.17, -0.1, 0.54, LEAF, sub=1, rough=0.35, seed=7)


@piece
def conifer():
    cyl(0.05, 0.2, 0, 0, 0, 'wood_walnut', n=6, cap=False)
    n = 22
    for i, (r, z, h) in enumerate(((0.3, 0.13, 0.36), (0.245, 0.33, 0.33), (0.185, 0.53, 0.29), (0.12, 0.72, 0.28))):
        v = [(0, 0, z + h), (0, 0, z + 0.05)]
        for k in range(n):
            q = r * (1 if k % 2 else 0.8)
            x, y = polar(q, 360 * k / n + i * 23)
            v.append((x, y, z - (0.02 if k % 2 else 0)))
        f = [(0, 2 + k, 2 + (k + 1) % n) for k in range(n)] + [(1, 2 + (k + 1) % n, 2 + k) for k in range(n)]
        add('tier', v, f, LEAF, smooth=True)


# ---- the street -------------------------------------------------------------------------------

@piece
def lamp():
    lathe([(0, 0), (0.15, 0), (0.15, 0.1), (0.09, 0.2), (0.06, 0.5), (0.045, 2.7), (0, 2.7)], 0, 0, 0, IRON, n=8)
    ring(0.32, 0.03, 0, -0.32, 2.7, IRON, axis='x', n=8, k=5, a0=0, a1=180).rotation_euler = (0, math.radians(-90), 0)
    lathe([(0, 0), (0.24, 0.0), (0.24, 0.04), (0.06, 0.18), (0, 0.2)], 0, -0.64, 2.55, IRON, n=10)
    lathe([(0, -0.13), (0.12, -0.1), (0.17, 0.01), (0, 0.01)], 0, -0.64, 2.55, 'g:lamp_warm:18', n=10)
    ring(0.12, 0.015, 0, 0, 1.75, IRON, axis='y', n=8, k=4)


@piece
def lamp_bollard():
    cyl(0.07, 0.55, 0, 0, 0, IRON, n=8)
    cyl(0.075, 0.12, 0, 0, 0.55, 'g:lamp_warm:18', n=8)
    cyl(0.09, 0.05, 0, 0, 0.67, IRON, n=8)


@piece
def lamp_globe():
    lathe([(0, 0), (0.13, 0), (0.12, 0.12), (0.05, 0.22), (0.04, 2.1), (0, 2.1)], 0, 0, 0, IRON, n=8)
    bar((-0.32, 0, 2.05), (0.32, 0, 2.05), 0.025, IRON)
    for x, z in ((-0.32, 2.2), (0.32, 2.2), (0, 2.45)):
        blob(0.14, x, 0, z, 'g:lamp_warm:18', sub=2)
    cyl(0.03, 0.35, 0, 0, 2.05, IRON, n=5)


@piece
def signal():
    cyl(0.05, 2.5, 0, 0, 0, IRON, n=8, r2=0.04)
    cyl(0.11, 0.12, 0, 0, 0, IRON, n=8)
    box(0.26, 0.2, 0.7, 0, -0.14, 1.85, 'plastic_charcoal', 0.03)
    for z, m in ((2.36, 'g:led_red:5'), (2.13, 'wood_dark'), (1.9, 'leaf_dark')):
        cyl(0.075, 0.04, 0, -0.25, z, m, n=10, axis='y')
    box(0.2, 0.14, 0.24, 0.16, 0, 1.2, 'plastic_charcoal', 0.02)


@piece
def bench():
    for x in (-0.55, 0.55):
        box(0.06, 0.42, 0.06, x, 0, 0.32, IRON)
        box(0.06, 0.06, 0.33, x, -0.17, 0, IRON)
        box(0.06, 0.06, 0.72, x, 0.2, 0, IRON, rx=-8)
    for i in range(3):
        box(1.4, 0.11, 0.045, 0, -0.14 + i * 0.13, 0.378, 'wood_honey', 0.012)
    for i in range(2):
        box(1.4, 0.04, 0.12, 0, 0.22 + 0.02 * i, 0.5 + i * 0.16, 'wood_honey', 0.012, rx=-8)


@piece
def bin_():
    lathe([(0, 0), (0.17, 0), (0.2, 0.06), (0.22, 0.56), (0.2, 0.6), (0.2, 0.66), (0.1, 0.76), (0, 0.78)], 0, 0, 0, 's:door', n=12)
    ring(0.215, 0.02, 0, 0, 0.5, 'pot_cream', n=12, k=4)


@piece
def bins():
    for x, m, lid in ((-0.36, 'out_green', 'out_green_dark'), (0.36, 'out_car_glass', 'fabric_slate')):
        frustum(0.48, 0.52, 0.58, 0.62, 0.82, x, 0, 0.06, m, 0.03)
        box(0.62, 0.68, 0.07, x, -0.01, 0.875, lid, 0.025)
        cyl(0.08, 0.5, x, 0.24, 0.08, TYRE, n=8, axis='x')


@piece
def hydrant():
    lathe([(0, 0), (0.14, 0), (0.14, 0.05), (0.095, 0.07), (0.095, 0.38), (0.13, 0.4), (0.13, 0.44), (0.08, 0.53), (0.03, 0.56), (0, 0.6)], 0, 0, 0, 'out_red', n=10)
    cyl(0.05, 0.32, 0, 0, 0.29, 'out_yellow', n=8, axis='x')


@piece
def postbox():
    lathe([(0, 0), (0.2, 0), (0.2, 0.06), (0.17, 0.08), (0.17, 0.92), (0.22, 0.95), (0.2, 1.02), (0, 1.1)], 0, 0, 0, 'out_blue', n=14)
    box(0.2, 0.05, 0.04, 0, -0.165, 0.78, 'ink')
    box(0.18, 0.03, 0.22, 0, -0.165, 0.45, 'paper_sheet')


@piece
def mailbox():
    box(0.08, 0.08, 0.73, 0, 0, 0, 'pot_cream')
    extrude([(-0.11, 0), (0.11, 0), (0.11, 0.12), (0.07, 0.2), (-0.07, 0.2), (-0.11, 0.12)], 0.42, 'y', 's:door', 0, 0, 0.72)
    box(0.02, 0.05, 0.2, 0.125, 0.05, 0.82, 'out_red')


@piece
def shelter():
    """A bus stop."""
    for x in (-1.1, 1.1):
        for y in (-0.42, 0.42):
            box(0.07, 0.07, 1.76, x, y, 0, IRON)
    box(2.5, 1.15, 0.08, 0, 0, 1.75, 's:cloth', 0.03)
    box(2.13, 0.03, 1.15, 0, 0.42, 0.35, 'glass')
    box(0.03, 0.77, 1.15, -1.1, 0, 0.35, 'glass')
    box(0.12, 0.8, 1.35, 1.1, 0, 0.25, IRON, 0.02)
    box(0.02, 0.66, 1.15, 1.035, 0, 0.35, 'g:lamp_warm:20')
    box(0.02, 0.66, 1.15, 1.165, 0, 0.35, 'g:water:20')
    box(1.5, 0.3, 0.06, -0.15, 0.2, 0.42, 'wood_honey')
    for x in (-0.7, 0.4):
        box(0.05, 0.24, 0.43, x, 0.2, 0, IRON)
    cyl(0.03, 2.2, -1.5, -0.3, 0, IRON, n=6)
    cyl(0.2, 0.04, -1.5, -0.3, 2.15, 'out_blue', n=14, axis='y')


@piece
def pit():
    """A street tree's square of soil with a low guard."""
    box(0.94, 0.94, 0.03, 0, 0, 0, 'out_earth')
    for s in (-1, 1):
        box(1.03, 0.05, 0.12, 0, s * 0.49, 0, IRON)
        box(0.05, 0.93, 0.12, s * 0.49, 0, 0, IRON)


@piece
def planter():
    frustum(1.0, 1.0, 1.16, 1.16, 0.46, 0, 0, 0, 'floor_tile_alt', 0.03)
    box(0.98, 0.98, 0.04, 0, 0, 0.44, 'out_earth')
    for i, (x, y) in enumerate(((-0.28, -0.28), (0.3, -0.25), (0.0, -0.36), (0.3, 0.3), (-0.3, 0.26))):
        blob(0.2, x, y, 0.52, LEAF if i % 2 else 's:flower', sub=1, rough=0.4, seed=i)


@piece
def kiosk():
    box(1.7, 1.2, 1.5, 0, 0, 0, 's:door~7')
    box(1.9, 1.4, 0.1, 0, 0, 1.495, 's:trim', 0.03)
    frustum(1.7, 1.2, 0.8, 0.4, 0.35, 0, 0, 1.59, 's:roof')
    box(1.35, 0.04, 0.62, 0, -0.6, 0.72, 'g:lamp_warm:15')
    box(1.6, 0.3, 0.06, 0, -0.72, 0.68, 's:trim')
    for i in range(6):
        box(0.26, 0.62, 0.03, -0.65 + i * 0.26, -0.87, 1.33, 's:cloth' if i % 2 else 's:cloth2', rx=22)
    for i, m in enumerate(('out_yellow', 'out_red', 'out_blue_pale', 'paper_sheet', 'leaf_light')):
        box(0.2, 0.03, 0.26, -0.5 + i * 0.25, -0.62, 0.32, m)
    for x in (-0.95, 0.95):
        cyl(0.13, 0.2, x, -0.85, 0, 'pot_terracotta', n=8, r2=0.16)
        blob(0.18, x, -0.85, 0.32, 's:flower', sub=1, rough=0.4, seed=2)


@piece
def foodcart():
    box(1.3, 0.75, 0.62, 0, 0, 0.32, 's:cloth', 0.04)
    box(1.4, 0.85, 0.06, 0, 0, 0.935, 'wall_cream', 0.02)
    for x in (-0.6, 0.6):
        cyl(0.025, 0.95, x, 0, 0.96, IRON, n=5)
    for i in range(6):
        c = 's:cloth' if i % 2 else 's:cloth2'
        box(0.27, 1.13, 0.05, -0.675 + i * 0.27, 0, 1.9, c)
        box(0.27, 0.03, 0.19, -0.675 + i * 0.27, -0.58, 1.76, c)
    box(1.2, 0.04, 0.05, 0, 0, 1.84, 'g:lamp_warm:15')
    for s in (-1, 1):
        cyl(0.3, 0.06, -0.3, s * 0.42, 0.3, TYRE, n=14, axis='y')
        cyl(0.2, 0.075, -0.3, s * 0.42, 0.3, 'out_yellow', n=10, axis='y')
    box(0.05, 0.05, 0.34, 0.5, 0, 0, IRON)
    for x, m in ((-0.35, 'out_red'), (0.0, 'gold'), (0.35, 'leaf_light')):
        cyl(0.11, 0.16, x, 0.05, 0.99, m, n=8, r2=0.13)


@piece
def bikerack():
    for i in range(3):
        ring(0.24, 0.025, -0.5 + i * 0.5, 0, 0.28, 'floor_carpet_alt', axis='y', n=8, k=5, a0=180, a1=360).rotation_euler = (math.radians(-90), 0, 0)
        for s in (-1, 1):
            cyl(0.025, 0.28, -0.5 + i * 0.5 + s * 0.24, 0, 0, 'floor_carpet_alt', n=5)
    for x, m in ((-0.25, 'out_red'), (0.25, 'rug_teal')):
        for y in (-0.42, 0.42):
            ring(0.21, 0.022, x, y, 0.23, TYRE, axis='x', n=12, k=4)
        for p, q in (((-0.42, 0.23), (-0.1, 0.55)), ((0.42, 0.23), (-0.1, 0.55)), ((0.42, 0.23), (0.34, 0.66)), ((-0.1, 0.25), (0.36, 0.55))):
            bar((x, *p), (x, *q), 0.022, m, 5)
        bar((x - 0.17, 0.33, 0.68), (x + 0.17, 0.33, 0.68), 0.018, IRON, 4)
        box(0.09, 0.2, 0.05, x, -0.12, 0.56, IRON)


@piece
def cone():
    box(0.26, 0.26, 0.03, 0, 0, 0, 'out_orange')
    cyl(0.1, 0.36, 0, 0, 0.025, 'out_orange', n=8, r2=0.025)
    cyl(0.079, 0.08, 0, 0, 0.16, 'paper_sheet', n=8, r2=0.062, cap=False)


# ---- roofs ------------------------------------------------------------------------------------

@piece
def tank():
    """A wooden water tank on steel legs."""
    for x in (-0.42, 0.42):
        for y in (-0.42, 0.42):
            bar((x, y, 0), (x * 0.92, y * 0.92, 0.95), 0.04, IRON, 5)
    for a, b in (((-0.42, -0.42), (0.42, -0.42)), ((0.42, -0.42), (0.42, 0.42)), ((-0.42, 0.42), (-0.42, -0.42)), ((0.42, 0.42), (-0.42, 0.42))):
        bar((*a, 0.1), (*b, 0.85), 0.018, IRON, 4)
    box(1.15, 1.15, 0.07, 0, 0, 0.93, 'out_earth')
    cyl(0.56, 1.05, 0, 0, 0.995, 'skin_3~4', n=16, r2=0.53)
    for z in (1.15, 1.5, 1.85):
        cyl(0.572, 0.035, 0, 0, z, IRON, n=16, cap=False)
    cyl(0.66, 0.42, 0, 0, 2.03, 's:roof', n=16, r2=0.03)


@piece
def ac():
    box(0.9, 0.66, 0.5, 0, 0, 0.08, 'metal_soft', 0.03)
    cyl(0.23, 0.02, -0.18, 0, 0.575, 'out_grille', n=12)
    cyl(0.07, 0.03, -0.18, 0, 0.585, 'metal_soft', n=8)
    for i in range(3):
        box(0.03, 0.68, 0.3, 0.2 + i * 0.09, 0, 0.18, 'floor_carpet')
    for x in (-0.36, 0.36):
        box(0.08, 0.6, 0.085, x, 0, 0, IRON)


@piece
def acbig():
    box(1.9, 1.2, 0.75, 0, 0, 0.1, 'metal_soft', 0.04)
    box(1.7, 1.0, 0.105, 0, 0, 0, IRON)
    for x in (-0.48, 0.48):
        cyl(0.36, 0.13, x, 0, 0.84, 'floor_carpet', n=14, cap=False)
        cyl(0.34, 0.03, x, 0, 0.845, 'out_grille', n=14)
        box(0.66, 0.05, 0.03, x, 0, 0.88, 'metal_soft', rz=35)
    for i in range(5):
        box(0.2, 0.03, 0.5, -0.72 + i * 0.36, -0.6, 0.2, 'floor_carpet_alt')
    box(0.32, 0.42, 0.5, 1.08, 0.2, 0.1, 'metal_soft')


@piece
def vent():
    cyl(0.12, 0.5, 0, 0, 0, 'metal_soft', n=8)
    lathe([(0, 0), (0.12, 0.0), (0.24, 0.04), (0.22, 0.2), (0.1, 0.3), (0, 0.32)], 0, 0, 0.48, 'out_steel', n=10)


@piece
def duct():
    box(1.7, 0.36, 0.36, 0, 0, 0.16, 'metal_soft', 0.02)
    for x in (-0.6, 0, 0.6):
        box(0.05, 0.42, 0.42, x, 0, 0.13, 'floor_carpet')
        box(0.05, 0.3, 0.14, x, 0, 0, IRON)
    box(0.36, 0.37, 0.7, 0.86, 0, 0, 'metal_soft', 0.02)


@piece
def hut():
    """The stair head: a small roof house with a door."""
    box(1.5, 1.3, 1.5, 0, 0, 0, 's:wall')
    box(1.66, 1.46, 0.1, 0, 0, 1.495, 's:trim', 0.02)
    on_wall(0, -0.65, '-y', -0.2, 0.7, 1.2, 0.05, 0.04, 's:door')
    box(0.14, 0.1, 0.1, -0.2, -0.68, 1.32, 'g:lamp_warm:18')
    on_wall(0.75, 0, '+x', 0.1, 0.4, 0.4, 0.8, 0.03, 'w:2')


@piece
def skylight():
    box(1.3, 0.9, 0.16, 0, 0, 0, 's:trim')
    extrude([(-0.4, 0), (0.4, 0), (0, 0.32)], 1.2, 'x', 'w:3', 0, 0, 0.155)
    for x in (-0.6, -0.2, 0.2, 0.6):
        for s in (-1, 1):
            bar((x, s * 0.41, 0.16), (x, 0, 0.49), 0.018, 's:trim', 4)


@piece
def dish():
    cyl(0.03, 0.55, 0, 0, 0, IRON, n=5)
    lathe([(0, 0), (0.18, 0.03), (0.33, 0.12), (0.34, 0.14), (0.18, 0.06), (0, 0.03)], 0, 0, 0.55, 'out_steel', n=12).rotation_euler = (math.radians(50), 0, 0)


@piece
def solar():
    for y in (-0.55, 0.55):
        box(1.7, 0.9, 0.05, 0, y, 0.24, 'out_steel', rx=22)
        for i in range(3):
            box(0.52, 0.82, 0.056, -0.55 + i * 0.55, y - 0.004, 0.245, 'out_panel', rx=22)
        for x in (-0.7, 0.7):
            box(0.04, 0.04, 0.38, x, y + 0.36, 0, IRON)


@piece
def roofgarden():
    box(2.2, 1.5, 0.08, 0, 0, 0, 'floor_wood_dark~4')
    for x, y, w, d in ((-0.95, 0, 0.32, 1.4), (0, 0.62, 1.4, 0.3)):
        box(w, d, 0.34, x, y, 0.075, 'floor_tile_alt', 0.02)
        k = max(w, d)
        for i in range(int(k / 0.3)):
            a = -k / 2 + 0.18 + i * 0.3
            blob(0.2, x + (a if w > d else 0), y + (a if d > w else 0), 0.45, LEAF if i % 3 else 's:flower', sub=1, rough=0.4, seed=i)
    box(0.5, 0.42, 0.18, 0.55, -0.2, 0.1, 's:cloth', 0.03)
    box(0.5, 0.1, 0.36, 0.55, 0.02, 0.105, 's:cloth', 0.03)
    cyl(0.2, 0.26, -0.1, -0.3, 0.075, 'wall_cream', n=10)


@piece
def pergola():
    """A timber frame with a climber over it, a table and string lights: something for a big roof."""
    box(2.5, 1.9, 0.07, 0, 0, 0, 'floor_wood~4')
    for x in (-1.12, 1.12):
        for y in (-0.82, 0.82):
            box(0.1, 0.1, 1.55, x, y, 0.065, 'wood_dark')
    for y in (-0.82, 0.82):
        box(2.6, 0.08, 0.12, 0, y, 1.61, 'wood_dark')
    for i in range(7):
        box(0.06, 2.0, 0.09, -1.14 + i * 0.38, 0, 1.725, 'wood_honey')
    for i, (x, y) in enumerate(((-0.9, 0.7), (-0.45, 0.75), (-1.05, 0.25), (0.85, 0.75), (-1.0, -0.2))):
        blob(0.3, x, y, 1.84, LEAF, sub=1, rough=0.45, seed=i + 30, sz=0.5)
    for i in range(6):
        blob(0.045, -0.95 + i * 0.38, -0.86, 1.52 - 0.05 * (i % 2), 'g:lamp_warm:15', sub=1)
    cyl(0.4, 0.05, 0.1, 0, 0.6, 'wood_light', n=12)
    cyl(0.05, 0.54, 0.1, 0, 0.065, IRON, n=6)
    for a in (20, 140, 260):
        x, y = polar(0.62, a)
        cyl(0.16, 0.38, 0.1 + x, y, 0.065, 's:cloth', n=8)


@piece
def mast():
    cyl(0.05, 1.8, 0, 0, 0, 'out_steel', n=6, r2=0.02)
    for z in (0.7, 1.15):
        bar((-0.25, 0, z), (0.25, 0, z), 0.015, 'out_steel', 4)
    blob(0.06, 0, 0, 1.82, 'g:led_red:15', sub=1)


# ---- the campus -------------------------------------------------------------------------------

@piece
def loop():
    """The campus sculpture: a person standing inside a great open loop."""
    cyl(1.25, 0.22, 0, 0, 0, 'floor_concrete', n=24)
    cyl(1.05, 0.15, 0, 0, 0.21, 'floor_tile_alt', n=24)
    ring(0.98, 0.13, 0, 0, 1.36, 'out_orange', axis='y', n=28, k=8, a0=-68, a1=248)
    for x in (-0.1, 0.1):
        cyl(0.1, 0.62, x, 0, 0.355, 'fabric_teal', n=8, r2=0.07)
    lathe([(0, 0.92), (0.17, 0.95), (0.2, 1.35), (0.12, 1.55), (0, 1.58)], 0, 0, 0, 'fabric_teal', n=10)
    blob(0.21, 0, 0, 1.76, 'fabric_teal', sub=2)
    for s in (-1, 1):
        bar((s * 0.14, 0, 1.44), (s * 0.62, 0, 1.86), 0.06, 'fabric_teal', 7)
    for a in range(0, 360, 60):
        x, y = polar(1.14, a)
        cyl(0.05, 0.05, x, y, 0.21, 'g:lamp_warm:18', n=6)


@piece
def fountain():
    lathe([(0, 0), (1.5, 0), (1.55, 0.3), (1.5, 0.38), (1.34, 0.38), (1.3, 0.1), (0, 0.1)], 0, 0, 0, 'floor_tile_alt', n=28)
    cyl(1.33, 0.05, 0, 0, 0.24, 'water~5', n=28)
    lathe([(0, 0.2), (0.2, 0.2), (0.14, 0.5), (0.18, 0.72), (0.62, 0.84), (0.66, 0.92), (0.6, 0.92), (0.1, 0.86), (0, 0.86)], 0, 0, 0, 'floor_tile_alt', n=18)
    cyl(0.58, 0.02, 0, 0, 0.89, 'water~5', n=18)
    lathe([(0, 0.86), (0.1, 0.86), (0.07, 1.1), (0.2, 1.2), (0.22, 1.25), (0, 1.25)], 0, 0, 0, 'floor_tile_alt', n=12)
    for a in range(0, 360, 45):
        c, s = polar(1, a)
        for (r0, z0), (r1, z1) in (((0.2, 1.24), (0.42, 1.2)), ((0.42, 1.2), (0.54, 0.92)), ((0.63, 0.92), (0.82, 0.76)), ((0.82, 0.76), (0.92, 0.3))):
            bar((r0 * c, r0 * s, z0), (r1 * c, r1 * s, z1), 0.022, 'whiteboard', 4)


@piece
def picnic():
    box(1.4, 0.56, 0.06, 0, 0, 0.56, 'wood_honey~4', 0.012)
    for s in (-1, 1):
        box(1.4, 0.24, 0.05, 0, s * 0.56, 0.32, 'wood_honey~4', 0.012)
    for x in (-0.48, 0.48):
        for s in (-1, 1):
            bar((x, s * 0.6, 0), (x, s * 0.16, 0.58), 0.04, 'wood_dark', 4)
        box(0.06, 1.2, 0.055, x, 0, 0.268, 'wood_dark')
    box(0.24, 0.16, 0.02, -0.25, 0.02, 0.618, 'fabric_slate')
    cyl(0.05, 0.09, 0.3, -0.08, 0.618, 'paper_sheet', n=8)


@piece
def flag():
    cyl(0.12, 0.1, 0, 0, 0, 'floor_concrete', n=10)
    cyl(0.03, 3.4, 0, 0, 0.095, 'whiteboard', n=6)
    blob(0.06, 0, 0, 3.53, 'gold', sub=1)
    n, v = 5, []
    for i in range(n + 1):
        t = i / n
        y = 0.09 * math.sin(t * 6.5) * t
        v += [(0.02 + t * 1.05, y + e, z - 0.05 * t) for e in (-0.01, 0.01) for z in (3.4, 2.75)]
    f = [(0, 1, 3, 2), (4 * n, 4 * n + 2, 4 * n + 3, 4 * n + 1)]
    for i in range(0, 4 * n, 4):
        f += [(i, i + 4, i + 5, i + 1), (i + 2, i + 3, i + 7, i + 6), (i, i + 2, i + 6, i + 4), (i + 1, i + 5, i + 7, i + 3)]
    add('flag', v, f, 's:cloth')


@piece
def carport():
    """Solar panels on a steel frame over two parking bays."""
    for x in (-2.1, 2.1):
        bar((x, 0.7, 0), (x, 0.7, 1.82), 0.06, 'whiteboard', 8)
        bar((x, 0.7, 1.3), (x, -0.7, 1.7), 0.04, 'whiteboard', 6)
    box(4.7, 2.5, 0.07, 0, 0, 1.78, 'out_steel', rx=5)
    for i in range(6):
        for y in (-0.6, 0.6):
            box(0.7, 1.12, 0.075, -1.9 + i * 0.76, y, 1.785 + y * 0.087, 'out_panel', rx=5)


@piece
def bridge():
    up = lambda t: 0.34 * (1 - t * t)
    for i in range(9):
        t = i / 4 - 1
        box(0.3, 1.0, 0.07, t * 1.35, 0, up(t), 'wood_honey~4', ry=t * 26)
        if i % 2 == 0:
            for s in (-1, 1):
                box(0.06, 0.06, 0.5, t * 1.35, s * 0.46, up(t), 'out_red')
    for s in (-1, 1):
        for i in range(8):
            a, b = i / 4 - 1, (i + 1) / 4 - 1
            bar((a * 1.35, s * 0.46, up(a) + 0.5), (b * 1.35, s * 0.46, up(b) + 0.5), 0.035, 'out_red', 5)


@piece
def rock():
    blob(0.36, 0, 0, 0.1, 'floor_concrete_dark', sx=1.3, sy=0.9, sz=0.75, sub=2, rough=0.7, seed=5, floor=-0.02)
    blob(0.2, 0.42, 0.14, 0.05, 'floor_concrete', sub=1, rough=0.7, seed=9, floor=-0.02)


@piece
def hoop():
    cyl(0.05, 1.9, 0, 0.35, 0, 'fabric_slate', n=6)
    bar((0, 0.35, 1.85), (0, 0.02, 1.95), 0.035, 'fabric_slate', 5)
    box(1.0, 0.05, 0.68, 0, 0, 1.7, 'paper_sheet')
    box(0.4, 0.06, 0.28, 0, -0.004, 1.78, 'out_red')
    box(0.33, 0.07, 0.21, 0, -0.005, 1.815, 'paper_sheet')
    ring(0.17, 0.02, 0, -0.2, 1.78, 'out_orange', n=12, k=4)
    cyl(0.12, 0.24, 0, -0.2, 1.54, 'paper_sheet', n=8, r2=0.17, cap=False)


# ---- passers-by -------------------------------------------------------------------------------
# Nobody on the street should be taken for staff: they wear one long coat from neck to knee and a
# brimmed hat (or carry an umbrella), and nobody in the office owns either.

def passer(hair, hat=None, bag=None, flare=0.21):
    for s, t in ((-1, 'legl'), (1, 'legr')):
        cyl(0.065, 0.24, 0.0, s * 0.08, 0.05, f's:legs-{t}', n=6)
        box(0.2, 0.12, 0.08, 0.03, s * 0.08, 0, f'metal_dark-{t}', 0.025)
    lathe([(0, 0.2), (flare, 0.2), (flare * 0.97, 0.3), (0.15, 0.55), (0.1, 0.67), (0, 0.69)], 0, 0, 0, 's:coat', n=11)
    ring(0.1, 0.035, 0, 0, 0.66, 's:hat', n=9, k=4)
    for s, t in ((-1, 'arml'), (1, 'armr')):
        if hat == 'umbrella' and s > 0:          # the arm that holds it up stays still
            bar((0, 0.15, 0.6), (0.1, 0.2, 0.5), 0.05, 's:coat', 5)
            blob(0.05, 0.11, 0.2, 0.52, 's:skin', sub=1)
            continue
        bar((0, s * 0.15, 0.6), (0.02, s * 0.22, 0.36), 0.05, f's:coat-{t}', 5)
        blob(0.05, 0.02, s * 0.225, 0.33, f's:skin-{t}', sub=1)
    blob(0.22, 0.0, 0, 0.87, 's:skin', sub=2, sz=0.95)
    blob(0.235, -0.03, 0, 0.91, 's:hair', sub=2, sz=0.93, floor=0.85)
    if hair == 'long':
        blob(0.19, -0.13, 0, 0.74, 's:hair', sub=1, sx=0.55, sy=1.05, sz=1.1)
    if hat == 'sun':
        lathe([(0, 1.02), (0.37, 0.98), (0.38, 1.01), (0.22, 1.03), (0.2, 1.19), (0.12, 1.24), (0, 1.24)], -0.02, 0, 0, 's:hat', n=14)
        ring(0.215, 0.022, -0.02, 0, 1.07, 's:coat', n=12, k=4)
    elif hat == 'bowler':
        lathe([(0, 1.0), (0.25, 1.0), (0.28, 1.05), (0.215, 1.03), (0.21, 1.2), (0.13, 1.3), (0, 1.32)], -0.02, 0, 0, 's:hat', n=12)
    elif hat == 'umbrella':
        cyl(0.014, 1.06, 0.11, 0.2, 0.44, 'metal_dark', n=4)
        lathe([(0, 1.44), (0.52, 1.36), (0.38, 1.53), (0.2, 1.61), (0, 1.64)], 0.1, 0.2, 0, 's:hat', n=8)
    if bag == 'basket':
        cyl(0.11, 0.13, 0.03, 0.3, 0.17, 'wall_trim-armr', n=8, r2=0.14)
        blob(0.09, 0.03, 0.3, 0.31, 's:flower-armr', sub=1)
    elif bag == 'case':
        box(0.28, 0.08, 0.19, 0.02, 0.27, 0.12, 'wood_dark-armr', 0.02)
    for s in (-1, 1):
        blob(0.026, 0.207, s * 0.075, 0.86, 'eye', sub=1, sx=0.5, sz=1.3)


@piece
def walker_a():
    passer('short', hat='sun', bag='case')


@piece
def walker_b():
    passer('long', hat='sun', bag='basket', flare=0.26)


@piece
def walker_c():
    passer('short', hat='bowler', bag='case')


@piece
def walker_d():
    passer('long', hat='umbrella', flare=0.25)


@piece
def dog():
    blob(0.13, 0, 0, 0.26, 's:hair', sx=1.6, sub=2)
    blob(0.11, 0.24, 0, 0.38, 's:hair', sub=2)
    blob(0.055, 0.34, 0, 0.36, 'wall_cream', sub=1, sx=1.2)
    blob(0.025, 0.4, 0, 0.375, 'ink', sub=1)
    for s in (-1, 1):
        blob(0.055, 0.2, s * 0.09, 0.44, 'wood_walnut', sub=1, sz=1.4, sy=0.6)
        for x, t in ((0.13, 'legl' if s < 0 else 'legr'), (-0.13, 'legr' if s < 0 else 'legl')):
            cyl(0.035, 0.2, x, s * 0.07, 0, f's:hair-{t}', n=5)
    bar((-0.2, 0, 0.3), (-0.3, 0, 0.46), 0.03, 's:hair', 5)
    ring(0.1, 0.018, 0.17, 0, 0.33, 'out_red', axis='x', n=8, k=4)


@piece
def bird():
    """Wings level; the game flaps them by scaling the height of the wing tips."""
    v = [(0.2, 0, 0.02), (-0.16, 0, 0.02), (0.02, -0.05, 0), (0.02, 0.05, 0)]
    add('body', v, [(0, 2, 1), (0, 1, 3), (0, 3, 2), (1, 2, 3)], 'whiteboard')
    for s in (-1, 1):
        v = [(0.09, s * 0.02, 0.01), (-0.07, s * 0.02, 0.01), (-0.02, s * 0.22, 0.1), (-0.12, s * 0.42, 0.05)]
        add('wing', v + [(x, y, z - 0.004) for x, y, z in v], [(0, 1, 2), (1, 3, 2), (4, 6, 5), (5, 6, 7), (0, 4, 5, 1), (1, 5, 7, 3), (3, 7, 6, 2), (2, 6, 4, 0)], 'whiteboard')


# ---- light versions for the Low setting: the same size and colours, without the fittings --------

def lo_wheels(xs, W, r=0.2):
    for x in xs:
        cyl(r, W + 0.04, x, 0, r, TYRE, n=8, axis='y')


def lo_lights(L, W, z):
    for s in (-1, 1):
        box(0.04, 0.2, 0.1, L / 2, s * (W / 2 - 0.18), z, 'g:out_headlight:25', skip=4)
        box(0.04, 0.2, 0.09, -L / 2, s * (W / 2 - 0.16), z + 0.02, 'g:led_red:25', skip=5)


@piece
def car_lo():
    L, W = 2.1, 1.0
    extrude([(-L / 2, 0.16), (L / 2, 0.16), (L / 2, 0.46), (0.5, 0.56), (-L / 2, 0.6)], W, 'y', 's:paint')
    extrude([(-0.86, 0.56), (0.48, 0.54), (0.14, 0.92), (-0.64, 0.92)], W - 0.12, 'y', GLASS)
    box(0.84, W - 0.1, 0.06, -0.25, 0, 0.92, 's:paint', skip=0)
    lo_wheels((-0.64, 0.66), W)
    lo_lights(L, W, 0.36)


@piece
def van_lo():
    L, W = 2.2, 1.04
    extrude([(-L / 2, 0.17), (L / 2, 0.17), (L / 2, 0.56), (0.7, 0.66), (0.28, 0.66), (0.28, 1.26), (-L / 2, 1.26)], W, 'y', 's:paint')
    extrude([(0.28, 0.66), (0.74, 0.66), (0.4, 1.18), (0.28, 1.18)], W - 0.12, 'y', GLASS)
    lo_wheels((-0.66, 0.68), W)
    lo_lights(L, W, 0.4)


@piece
def lamp_lo():
    cyl(0.07, 2.75, 0, 0, 0, IRON, n=5, r2=0.045, cap=False)
    bar((0, 0, 2.72), (0, -0.66, 2.78), 0.035, IRON, 4)
    cyl(0.24, 0.18, 0, -0.64, 2.56, IRON, n=7, r2=0.06)
    lathe([(0, -0.13), (0.17, 0.0), (0, 0.005)], 0, -0.64, 2.55, 'g:lamp_warm:18', n=6)


@piece
def parasol_lo():
    cyl(0.03, 1.72, 0, 0, 0, 'pot_cream', n=4, cap=False)
    n, r = 8, 0.95
    for i in range(n):
        (ax, ay), (bx, by) = polar(r, 360 * i / n), polar(r, 360 * (i + 1) / n)
        add('cloth', [(0, 0, 1.78), (ax, ay, 1.36), (bx, by, 1.36), (0, 0, 1.36)], [(0, 1, 2), (3, 2, 1), (0, 3, 1), (0, 2, 3)], 's:cloth' if i % 2 else 's:cloth2')
    cyl(0.42, 0.05, 0, 0, 0.6, 'wood_light', n=8)
    for a in (40, 160, 280):
        x, y = polar(0.72, a)
        box(0.34, 0.34, 0.05, x, y, 0.36, 's:cloth', rz=a, skip=0)


@piece
def bench_lo():
    for x in (-0.55, 0.55):
        box(0.06, 0.4, 0.38, x, 0, 0, IRON, skip=0)
    box(1.4, 0.38, 0.05, 0, -0.01, 0.38, 'wood_honey')
    box(1.4, 0.05, 0.28, 0, 0.23, 0.5, 'wood_honey', rx=-8)


# ---- build ------------------------------------------------------------------------------------

reset()
for name, fn in PIECES.items():
    PARTS.clear()
    fn()
    o = join(PARTS, name)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
require_parts(list(PIECES))
export(budget=35500, zfight_kit=True)
