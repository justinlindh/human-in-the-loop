"""Office shop: arcade. l1 a compact cabinet, l2 a full cabinet with a stool, l3 two cabinets and a neon sign."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
from common import _finish
import bmesh
import soft
from soft import box, front, slab

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}
L1_SCALE = 0.82
W, SIDE = 0.66, 0.05
TILT = math.radians(14)
# The side seen from the right, as (depth, height): up the back, over the top and down the front.
OUTLINE = [(0.3, 0.03), (0.3, 1.64), (0.23, 1.72), (-0.1, 1.72), (-0.2, 1.65), (-0.19, 1.53), (-0.05, 1.45), (-0.125, 1.08), (-0.29, 1.0), (-0.335, 0.92), (-0.29, 0.84), (-0.13, 0.78), (-0.12, 0.4), (-0.15, 0.03)]


def rounded(pts):
    """Cuts every corner of a closed outline once."""
    out = []
    for i, (a, b) in enumerate(pts):
        c, d = pts[(i + 1) % len(pts)]
        out += [(a * 0.75 + c * 0.25, b * 0.75 + d * 0.25), (a * 0.25 + c * 0.75, b * 0.25 + d * 0.75)]
    return out


def edge_band(name, path, w, x, material, t=0.011):
    """A raised strip w wide along a side's edge, following path (depth, height)."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for i, (y, z) in enumerate(path):
        (ya, za), (yb, zb) = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        L = math.hypot(yb - ya, zb - za)
        ny, nz = (zb - za) / L, -(yb - ya) / L        # outward, for a path that runs down the front
        ring = [bm.verts.new((x + sx * w / 2, y + ny * o, z + nz * o)) for sx, o in ((-1, -0.004), (-1, t), (1, t), (1, -0.004))]
        if rings:
            for k in range(3):
                bm.faces.new((rings[-1][k], rings[-1][k + 1], ring[k + 1], ring[k]))
        rings.append(ring)
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    return soft.crisp(_finish(o, name, material, 0, 1))


def cabinet(p, x=0, y=0, body='role_sales', screen='arcade_screen', marquee='neon_pink'):
    side = rounded(OUTLINE)
    top = next(i for i, q in enumerate(side) if q[1] > 1.71)
    parts = []
    for sx in (-1, 1):
        at = sx * (W - SIDE) / 2
        parts.append(prism(f'{p}side{sx}', side, SIDE, (at, 0, 0), body, bevel=0.006, segments=1))
        parts.append(edge_band(f'{p}band{sx}', [q for q in side[top:] if q[0] < 0.25], SIDE + 0.008, at, 'mug'))
    parts += [
        # The body stands on the floor; the sides stop just short of it, as if on a plinth.
        box(f'{p}core', (W - 2 * SIDE + 0.004, 0.24, 1.69), (0, 0.165, 0.845), 'plastic_charcoal', bevel=0),
        box(f'{p}base', (W - 2 * SIDE + 0.004, 0.16, 0.92), (0, -0.01, 0.46), 'plastic_charcoal', bevel=0),
        box(f'{p}head', (W - 2 * SIDE + 0.004, 0.22, 0.17), (0, -0.05, 1.606), 'plastic_charcoal', bevel=0),
        front(f'{p}kick', W - 2 * SIDE - 0.02, 0.58, 0.03, 0.05, 0, -0.1, 0.4, body, bevel=0.008),
        front(f'{p}coin', 0.2, 0.2, 0.02, 0.03, 0, -0.122, 0.44, 'metal_dark'),
        slab(f'{p}deck', W - 2 * SIDE, 0.29, 0.05, 0.04, (0, -0.2, 0.945), 'plastic_grey', bevel=0.012, rot=(TILT * 0.85, 0, 0)),
        front(f'{p}bezel', W - 2 * SIDE, 0.47, 0.05, 0.02, 0, -0.048, 1.255, 'plastic_charcoal', n=1),
        slab(f'{p}hood', W - 2 * SIDE, 0.17, 0.04, 0.02, (0, -0.09, 1.515), 'plastic_charcoal', bevel=0, n=1),
        cyl(f'{p}stick', 0.013, 0.08, (-0.14, -0.22, 1.0), 'metal_soft', verts=8, bevel=0),
        uvsphere(f'{p}ball', 0.036, (-0.14, -0.22, 1.055), 'role_designer', seg=10, rings=7),
    ]
    parts[-4].rotation_euler.x -= TILT
    for sx in (-1, 1):
        parts.append(front(f'{p}slot{sx}', 0.045, 0.06, 0.012, 0.012, sx * 0.045, -0.135, 0.46, 'role_marketer', n=1))
    for i, c in enumerate(['role_marketer', 'role_support', 'role_engineer']):
        parts.append(cyl(f'{p}btn{i}', 0.027, 0.026, (0.02 + i * 0.075, -0.225 + (i % 2) * 0.028, 0.967 + (i % 2) * 0.006), c, verts=12, bevel=0.006, segments=1, rot=(TILT * 0.85, 0, 0)))
    place(parts, x, y)
    place([plane(screen, W - 0.15, 0.37, (0, -0.0765, 1.255), 'screen', rot=(math.pi / 2 - TILT, 0, 0)),
           front(f'{p}_marquee', W - 2 * SIDE - 0.004, 0.15, 0.04, 0.02, 0, -0.165, 1.605, marquee)], x, y)
    return parts


def l1():
    # One compact cabinet in the engineering blue, played standing: a cabinet from the first level,
    # smaller than level 2's so each level reads as a step up. Everything built (the screen and
    # marquee too) scales about the item's origin.
    parts = cabinet('a_', 0, 0.2, body='role_engineer', screen='arcade2_screen', marquee='neon_cyan')
    for o in bpy.context.scene.objects:
        o.scale = [v * L1_SCALE for v in o.scale]
        o.location = o.location * L1_SCALE
    return parts


def l2():
    return cabinet('a_', 0, 0.2) + soft.stool('s_', 0.55, -0.35, h=0.5)


def l3():
    parts = cabinet('a_', -0.45, 0.2)
    parts += cabinet('b_', 0.45, 0.2, body='role_engineer', screen='arcade2_screen', marquee='neon_cyan')
    parts += soft.stool('s_', 0.0, -0.45, h=0.5, seat='fabric_mustard')
    parts.append(front('signback', 1.24, 0.5, 0.04, 0.2, 0, 0.47, 2.15, 'plastic_charcoal', bevel=0.012, n=5))
    return parts


def tube(name, pts, material, r=0.013, closed=False):
    """A square neon tube through (x, z) points on the sign's face."""
    bars, n = [], len(pts)
    for i in range(n if closed else n - 1):
        (x0, z0), (x1, z1) = pts[i], pts[(i + 1) % n]
        L = math.hypot(x1 - x0, z1 - z0)
        bars.append(box(f'{name}{i}', (L + r * 1.6, 0.02, 2 * r), ((x0 + x1) / 2, 0.44 - 0.0007 * (i % 2), (z0 + z1) / 2), material, bevel=0, rot=(0, -math.atan2(z1 - z0, x1 - x0), 0)))
    return bars


def neon():
    # A lightning bolt, and a round face with an open mouth chasing three dots.
    bars = tube('bolt', [(-0.42, 2.3), (-0.2, 2.18), (-0.33, 2.12), (-0.09, 1.99)], 'neon_pink')
    c, r = (0.12, 2.15), 0.13
    bars += tube('mouth', [c] + [(c[0] + r * math.cos(math.radians(a)), c[1] + r * math.sin(math.radians(a))) for a in range(35, 326, 29)], 'neon_cyan', closed=True)
    for i in range(3):
        bars.append(box(f'dot{i}', (0.04, 0.02, 0.04), (0.24 + i * 0.1, 0.44, c[1]), 'neon_cyan', bevel=0))
    join(bars, 'arcade_neon_glow')


reset(); join(l1(), 'arcade_l1'); export(tier_path(1), budget=BUDGET[1])
reset(); join(l2(), 'arcade_l2'); export(tier_path(2), budget=BUDGET[2])
reset(); join(l3(), 'arcade_l3'); neon(); export(tier_path(3), budget=BUDGET[3])
