"""Office shop: nap_pod. l1 bean bag, l2 daybed in a curtained corner, l3 sleep pod with an open glass canopy."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
import numpy as np
from sculpt import Field, ellipsoid, rbox, rot

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}


def build(level, fn, name):
    reset()
    join(fn(), f'{name}_l{level}')
    export(tier_path(level), budget=BUDGET[level])


def l1():
    F = Field((-0.62, -0.5, -0.02), (0.62, 0.6, 0.82), 0.011)
    F.add(ellipsoid((0, 0.05, 0.24), (0.51, 0.465, 0.24), None, 2.4))
    F.add(ellipsoid((0, 0.3, 0.42), (0.42, 0.21, 0.3), None, 2.2), 0.1)
    parts = [F.mesh('bag', 620, mat('fabric_terracotta'), soft=1.8)]
    for i, (w, d, turn) in enumerate(((0.4, 0.3, 0.35), (0.36, 0.26, 0.25))):
        parts.append(soft.slab(f'blanket{i}', w, d, 0.055, 0.04, (0.62, -0.1, 0.028 + i * 0.054), 'fabric_teal', bevel=0.022, segments=2, rot=(0, 0, turn)))
    return parts + soft.pile('sb', -0.62, -0.12, 0.0, seed=4)


# Curtain and all, the bed is no deeper than a couch, so people still get past it and see over it.
BED_Y = 0.01                  # the middle of the bed, front to back
BED_TOP = 0.4                 # the top of the mattress
FOOT, HEAD = -0.74, 0.7       # its two ends
CURTAIN_Y = 0.415
LINEN, LINEN_SHADE = 'pot_cream', 'stone'    # a brighter white glows in the sun


def arch(name, x, w, low, high, t, material):
    """A board across the bed at x, its top edge an arch from low at the corners to high in the middle."""
    n = 10
    pts = [(-w / 2, 0.1), (w / 2, 0.1)] + [(w / 2 - w * i / n, low + (high - low) * math.sin(math.pi * i / n) ** 0.7) for i in range(n + 1)]
    o = soft.outline(name, pts, t, (0, 0, 0), material, bevel=0.018)
    return place([o], x, BED_Y, math.pi / 2)[0]


def crescent(name, R, x, y, z, t, material, tilt=0.35):
    """A fat crescent moon, open to the upper left seen from the front."""
    bite, off, n = R * 0.8, R * 0.52, 16
    meet = math.acos((off * off + R * R - bite * bite) / (2 * off * R))
    inner = math.acos((off * off + bite * bite - R * R) / (2 * off * bite))
    pts = [(R * math.cos(a), R * math.sin(a)) for a in (meet + (2 * math.pi - 2 * meet) * i / n for i in range(n + 1))]
    pts += [(off + bite * math.cos(a), bite * math.sin(a)) for a in (math.pi + (math.pi - inner) - (2 * math.pi - 2 * inner) * i / n for i in range(1, n))]
    turn = math.pi - tilt
    pts = [(px * math.cos(turn) - pz * math.sin(turn), px * math.sin(turn) + pz * math.cos(turn)) for px, pz in pts]
    return soft.outline(name, pts, t, (x, y, z), material, bevel=0.012)


def star(name, r, x, y, z, material):
    pts = [((r if i % 2 == 0 else r * 0.48) * math.sin(math.pi * i / 5), (r if i % 2 == 0 else r * 0.48) * math.cos(math.pi * i / 5)) for i in range(10)]
    return soft.outline(name, pts, 0.08, (x, y, z), material)


def curtain(name, x0, x1, z0, z1, folds, deep, material):
    """Cloth hanging in folds from a rail: wavy in plan, the folds deeper toward the hem."""
    import bpy, bmesh
    me, bm = bpy.data.meshes.new(name), bmesh.new()
    n, rows = folds * 5, 2

    def at(i, r, side):
        u, v = i / n, r / rows
        d = deep * (0.45 + 0.55 * v)
        return bm.verts.new((x0 + (x1 - x0) * u, CURTAIN_Y + d * math.sin(2 * math.pi * folds * u) + side * 0.008, z1 + (z0 - z1) * v))
    grid = [[[at(i, r, side) for r in range(rows + 1)] for i in range(n + 1)] for side in (-1, 1)]
    for s, g in enumerate(grid):
        for i in range(n):
            for r in range(rows):
                bm.faces.new((g[i][r], g[i + 1][r], g[i + 1][r + 1], g[i][r + 1]))
    a, b = grid
    for i in range(n):
        for r in (0, rows):
            bm.faces.new((a[i][r], a[i + 1][r], b[i + 1][r], b[i][r]))
    for i in (0, n):
        for r in range(rows):
            bm.faces.new((a[i][r], a[i][r + 1], b[i][r + 1], b[i][r]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
        f.material_index = 0
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(material))
    return o


def l2():
    """A daybed in its own corner: a low bed, a night-blue curtain behind it and a moon that glows.
    The moon hangs along the back and not on the headboard, which turns its back to the camera when the
    bed stands against the other wall. Nothing hangs over the mattress: the game rests a sleeper on the
    first surface under them. The pillow is at +x, the end away from the default camera when the item is
    not turned, so a sleeper's face shows. The pod's is too."""
    y, mid, long = BED_Y, (FOOT + HEAD) / 2, HEAD - FOOT
    parts = [
        box('frame', (long, 0.7, 0.13), (mid, y, 0.175), 'wood_honey', bevel=0.03, segments=1),
        box('mattress', (long - 0.06, 0.66, 0.18), (mid, y, BED_TOP - 0.09), LINEN_SHADE, bevel=0.055, segments=3),
        arch('headboard', HEAD, 0.74, 0.5, 0.7, 0.055, 'wood_honey'),
        arch('footboard', FOOT, 0.74, 0.36, 0.44, 0.05, 'wood_honey'),
    ]
    # The pillow has a dent where the head goes, so a sleeper's head lies in it and the body stays on the bed.
    P = Field((0.2, -0.4, BED_TOP - 0.02), (0.72, 0.45, 0.66), 0.007)
    P.add(ellipsoid((0.49, y, BED_TOP + 0.065), (0.17, 0.29, 0.07), None, 3.0)).cut(ellipsoid((0.3, -0.02, 0.83), (0.38, 0.42, 0.37), None, 2.0), 0.06)
    parts.append(P.mesh('pillow', 260, mat(LINEN), soft=1.6))
    for x in (FOOT + 0.09, HEAD - 0.09):
        for sy in (-1, 1):
            parts.append(cyl(f'leg{x}{sy}', 0.03, 0.12, (x, y + sy * 0.3, 0.06), 'wood_dark', verts=8, bevel=0))
    # The duvet lies on the bed and hangs over its front edge; its top end is turned down, white side up.
    under = rbox((mid, y + 0.1, BED_TOP - 0.24), (long / 2 + 0.05, 0.425, 0.238), 0.05)
    slant = lambda q: q[..., 0] - 0.02 - 0.22 * (q[..., 1] - y)
    F = Field((-0.85, -0.5, 0.12), (0.4, 0.5, 0.52), 0.009)
    F.add(rbox((FOOT + 0.53, y, BED_TOP - 0.11), (0.5, 0.368, 0.145), 0.06)).cut(under, 0.01)
    F.keep(slant, 0.02).keep(lambda q: 0.2 + 0.012 * np.sin(q[..., 0] * 26) - q[..., 2], 0.012)
    F.keep(lambda q: q[..., 1] - 0.36)
    parts.append(F.mesh('duvet', 540, mat('fabric_navy'), soft=1.4))
    G = Field((-0.3, -0.5, 0.12), (0.35, 0.5, 0.54), 0.009)
    G.add(rbox((0, y, BED_TOP - 0.107), (0.5, 0.381, 0.165), 0.07)).cut(under, 0.01)
    G.keep(lambda q: np.abs(slant(q) + 0.03) - 0.09, 0.03).keep(lambda q: 0.215 - q[..., 2], 0.012)
    G.keep(lambda q: q[..., 1] - 0.36)
    parts.append(G.mesh('fold', 280, mat(LINEN), soft=1.4))
    # The night table, with a wind-up alarm clock.
    parts += soft.side_table('t_', HEAD + 0.26, 0.1, r=0.2, h=0.44)
    clock = [
        cyl('c_body', 0.075, 0.055, (0, 0, 0.095), 'fabric_terracotta', verts=14, bevel=0.012, segments=1, rot=(math.pi / 2, 0, 0)),
        cyl('c_face', 0.058, 0.012, (0, -0.028, 0.095), 'paper_sheet', verts=14, bevel=0, rot=(math.pi / 2, 0, 0)),
        box('c_hand', (0.009, 0.006, 0.038), (0, -0.036, 0.11), 'plastic_charcoal', bevel=0),
        box('c_hand2', (0.032, 0.006, 0.009), (0.013, -0.036, 0.095), 'plastic_charcoal', bevel=0),
        uvsphere('c_bell0', 0.03, (-0.043, 0, 0.167), 'gold', seg=8, rings=5),
        uvsphere('c_bell1', 0.03, (0.043, 0, 0.167), 'gold', seg=8, rings=5),
    ]
    parts += soft.settle(clock, HEAD + 0.26, 0.1, 0.44, -0.5)
    # Slippers, in front of the night table.
    for i, (x, turn) in enumerate(((0.86, 7), (1.0, -6))):
        parts.append(soft.pad(f'slipper{i}', (x, -0.25, 0.036), (0.05, 0.1, 0.034), 'fabric_rose', 80, n=2.6, r=rot(0, 0, turn)))
    return parts


def l2_back():
    """The upright part along the back: posts, rail, curtain, moon and stars. It ends halfway, because even a
    bare rail past the pillow would keep people off the floor behind it: scenes only use places in full view."""
    top, parts, x0, x1 = 1.16, [], FOOT - 0.04, 0.1
    for x in (x0, x1):
        parts.append(cyl(f'post{x}', 0.02, top, (x, CURTAIN_Y, top / 2), 'wood_honey', verts=8, bevel=0))
        parts.append(uvsphere(f'knob{x}', 0.034, (x, CURTAIN_Y, top + 0.02), 'wood_honey', seg=10, rings=6))
    parts.append(cyl('rail', 0.016, x1 - x0, ((x0 + x1) / 2, CURTAIN_Y, top - 0.03), 'wood_honey', verts=8, bevel=0, rot=(0, math.pi / 2, 0)))
    parts.append(curtain('curtain', x0 + 0.03, x1 - 0.03, 0.16, top - 0.035, 8, 0.02, 'fabric_navy'))
    # At the foot end, clear of the sleeper's head from both sides the camera sees, and thick enough to
    # stand out of the cloth on both faces, so it shows from behind too.
    parts.append(crescent('moon', 0.23, -0.44, CURTAIN_Y, 0.82, 0.08, 'lamp'))
    for i, (r, x, z) in enumerate(((0.06, -0.08, 0.99), (0.05, 0.0, 0.76))):
        parts.append(star(f'star{i}', r, x, CURTAIN_Y, z, 'butter'))
    return parts


def l3():
    import bpy
    parts = [
        box('plinth', (1.95, 0.95, 0.16), (0, 0.05, 0.08), 'plastic_charcoal', bevel=0.05, segments=3),
        box('tub', (1.85, 0.88, 0.42), (0, 0.05, 0.37), 'plastic_white', bevel=0.16, segments=4),
        box('mattress', (1.6, 0.66, 0.1), (0, 0.05, 0.6), 'fabric_slate', bevel=0.045, segments=3),
        box('pillow', (0.3, 0.46, 0.09), (0.62, 0.05, 0.68), 'paper_sheet', bevel=0.04, segments=3),
        box('duvet', (0.9, 0.7, 0.07), (-0.28, 0.05, 0.66), 'fabric_teal', bevel=0.03, segments=2),
        box('console', (0.26, 0.2, 0.34), (1.08, -0.2, 0.33), 'plastic_white', bevel=0.06, segments=3),
        box('step', (0.6, 0.2, 0.1), (0.1, -0.5, 0.05), 'metal_soft', bevel=0.02),
    ]
    return parts


def l3_canopy():
    """A shallow glass lid in a white rim, hinged along the back edge and standing open behind the bed.
    Nothing of it may hang over the mattress: the game rests a sleeper on the first surface under them."""
    import bpy
    from mathutils import Matrix
    lid = lathe('nap_pod_canopy', [(0.5, 0.0), (0.46, 0.09), (0.36, 0.16), (0.2, 0.2), (0.001, 0.21)], (0, 0, 0), 'glass', steps=20)
    rim = torus('lid_rim', 0.5, 0.022, (0, 0, 0), 'plastic_white', major_seg=28, minor_seg=6)
    stand = Matrix.Translation((0, 0.47, 0.57)) @ Matrix.Rotation(math.radians(-89), 4, 'X') @ Matrix.Translation((0, -0.37, 0)) @ Matrix.Diagonal((1.7, 0.74, 1, 1))
    for o in (lid, rim):
        o.data.transform(stand @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
    hinge = box('hinge', (0.7, 0.07, 0.07), (0, 0.48, 0.57), 'plastic_white', bevel=0.025)
    return [rim, hinge]


reset()
join(l1(), 'nap_pod_l1'); export(tier_path(1), budget=BUDGET[1])
reset()
join(l2() + l2_back(), 'nap_pod_l2'); export(tier_path(2), budget=BUDGET[2])
reset()
parts = l3()
parts += l3_canopy()
join(parts, 'nap_pod_l3')
box('nap_pod_glow', (1.6, 0.02, 0.025), (0, -0.4, 0.2), 'neon_cyan', bevel=0)
box('nap_pod_screen_glow', (0.16, 0.01, 0.12), (1.08, -0.305, 0.42), 'neon_cyan', bevel=0)
export(tier_path(3), budget=BUDGET[3])
