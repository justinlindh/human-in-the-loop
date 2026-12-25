"""What the company is for, built in the office: one model per ambition, ambition_<kind>.glb, with all three
stages in it, and ambition_trophies.glb for the wall. --out <dir>/ambition.glb, --only rocket for one of them.

Every object's name starts with the stage it comes with, stage1_ to stage3_, and it stays from then on; one
that ends in _until3 goes when stage 3 comes. What moves is an object of its own under a group named for
it (rocket, heart, lamp). All stand on 2 x 2 m with their front to -Y, and look finished from all four sides.
"""
import math
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
import bpy  # noqa: E402
import common  # noqa: E402
from common import args, export, join, lathe, out_path, parent, plane, prism, require_parts, reset, sphere, torus, uvsphere  # noqa: E402
from era import lettering  # noqa: E402
import soft  # noqa: E402

TAU = math.tau
BUDGET = 6000
SIDES = [k * TAU / 4 for k in range(4)]     # the front, and on round


def box(name, size, loc, material, bevel=0.02, segments=2, rot=(0, 0, 0)):
    o = common.box(name, size, loc, material, bevel, segments, rot)
    return o if bevel else soft.crisp(o)


def cyl(name, r, depth, loc, material, verts=24, bevel=0.01, r2=None, rot=(0, 0, 0), segments=2):
    o = common.cyl(name, r, depth, loc, material, verts, bevel, r2, rot, segments)
    return o if bevel else soft.crisp(o)


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def group(name, x=0, y=0, z=0):
    """An empty that others move with."""
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.location = (x, y, z)
    bpy.context.view_layer.update()
    return o


def flat(name, w, h, x, y, z, a, material):
    """A little upright plate on a side: x along it, y out from the middle, turned to side `a`."""
    o = box(name, (w, 0.012, h), (0, 0, 0), material, 0)
    o.rotation_euler = (0, 0, a)
    o.location = (x * math.cos(a) + y * math.sin(a), x * math.sin(a) - y * math.cos(a), z)
    return o


# Grow as fast as the tools allow: a rocket of server racks and tape, still plugged in, with the jugs off the
# water cooler for boosters and a traffic cone for a nose.
RACK, RACK_H, RACK_Z = 0.5, 0.6, 0.32


def rack_unit(k):
    """A rack's parts, and its lights apart, so that they can go dark."""
    z, lights = RACK_Z + k * RACK_H, []
    p = [box(f'u{k}', (RACK, RACK, RACK_H), (0, 0, z + RACK_H / 2), 'plastic_white', 0.03)]
    for s, a in enumerate(SIDES):
        p.append(flat(f'f{k}{s}', 0.41, 0.5, 0, RACK / 2, z + 0.3, a, 'plastic_charcoal'))
        for i in range(5):
            zi = z + 0.11 + i * 0.095
            p.append(flat(f'b{k}{s}{i}', 0.35, 0.066, 0, RACK / 2 + 0.01, zi, a, 'metal_soft'))
            for j in range(3):
                lights.append(flat(f'd{k}{s}{i}{j}', 0.024, 0.028, -0.13 + j * 0.05, RACK / 2 + 0.018, zi, a, 'led' if (i + j + s) % 4 else 'led_amber'))
    return p, lights


def jug(k, a):
    x, y, z = 0.39 * math.sin(a), -0.39 * math.cos(a), 0.62
    body = [(0, 0), (0.125, 0), (0.135, 0.03), (0.135, 0.36), (0.045, 0.5), (0.045, 0.56), (0, 0.56)]
    return [lathe(f'j{k}', body, (x, y, z), 'glass_blue', steps=12), cyl(f'w{k}', 0.115, 0.27, (x, y, z + 0.155), 'marker_blue', verts=12, bevel=0),
            cyl(f's{k}', 0.146, 0.035, (x, y, z + 0.24), 'duck_yellow', verts=14, bevel=0), cyl(f'n{k}', 0.1, 0.11, (x, y, z - 0.05), 'metal_dark', verts=14, r2=0.055, bevel=0)]


def rocket():
    top = RACK_Z + 2 * RACK_H
    pad = [cyl('pad', 0.72, 0.07, (0, 0, 0.035), 'plastic_charcoal', verts=28, bevel=0.015, segments=1)]
    pad += [box(f'hz{i}', (0.13, 0.05, 0.012), (math.cos(i * TAU / 14) * 0.62, math.sin(i * TAU / 14) * 0.62, 0.074), 'duck_yellow', 0, rot=(0, 0, i * TAU / 14 + TAU / 4 + 0.6)) for i in range(14)]
    # Three blocks hold the bell up, so that it stands on something.
    pad += [box(f'cl{i}', (0.09, 0.09, 0.05), (math.cos(i * TAU / 3) * 0.2, math.sin(i * TAU / 3) * 0.2, 0.09), 'metal_soft', 0.01, 1) for i in range(3)]
    pad += [box('strip', (0.1, 0.34, 0.05), (0.86, -0.52, 0.025), 'plastic_white', 0.012, 1),
            box('swi', (0.05, 0.06, 0.02), (0.86, -0.4, 0.055), 'led_red', 0)]
    join(pad, 'stage1_pad')

    # The cable is its own, and the empties say where it ends and where the smoke comes out.
    flies, plug, socket = group('rocket'), (0.2, -0.26, 0.42), (0.84, -0.66, 0.04)
    soft.pipe('stage1_cable', [plug, (0.5, -0.5, 0.12), (0.7, -0.72, 0.03), socket], [0.018] * 4, 'ink', 90)
    group('cable_strip', *socket)
    parent(group('cable_rocket', *plug), flies)
    parent(group('nozzle', 0, 0, 0.11), flies)
    racks, lights = rack_unit(0)
    parent(join(lights, 'stage1_leds'), flies)
    first = racks + [cyl('bell', 0.22, 0.2, (0, 0, 0.215), 'metal_dark', verts=20, r2=0.13, bevel=0), cyl('glow', 0.18, 0.02, (0, 0, 0.118), 'marker_orange', verts=20, bevel=0)]
    for i in range(4):
        a = (i + 0.5) * TAU / 4
        fin = prism(f'fin{i}', [(0, 0), (0.34, -0.2), (0.36, 0.02), (0.02, 0.42)], 0.055, (0, 0, 0), 'marker_orange', 0.014, 1)
        fin.rotation_euler[2] = a - TAU / 4
        fin.location = (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.32)
        first.append(fin)
    parent(join(first, 'stage1_rocket'), flies)

    # The nose waits on a box beside the pad until there is something to put it on.
    wait = [box('bx', (0.34, 0.3, 0.26), (-0.78, -0.72, 0.13), 'cardboard', 0.012, 1), box('bt', (0.07, 0.31, 0.262), (-0.78, -0.72, 0.131), 'wood_light', 0)] + cone(-0.78, -0.72, 0.26, 0.62)
    join(wait, 'stage1_cone_until3')

    second, lights = rack_unit(1)
    parent(join(lights, 'stage2_leds'), flies)
    z = RACK_Z + RACK_H
    second += [box('tp', (RACK + 0.03, RACK + 0.03, 0.085), (0, 0, z), 'metal_soft', 0.01, 1)]
    for s, a in enumerate(SIDES):                       # tape, cut in a hurry
        for i, t in enumerate((-0.5, 0.42)):
            o = box(f'tx{s}{i}', (0.07, 0.012, 0.32), (0, 0, 0), 'metal_soft', 0, rot=(0, t, a))
            x, y = (-0.13, 0.14)[i], RACK / 2 + 0.022
            o.location = (x * math.cos(a) + y * math.sin(a), x * math.sin(a) - y * math.cos(a), z + 0.02)
            second.append(o)
    parent(join(second, 'stage2_rocket'), flies)

    gx, W = -0.77, 0.15
    tower = [box(f'po{s}{t}', (0.04, 0.04, 1.75), (gx + s * W, t * W, 0.9), 'wood_honey', 0.006, 1) for s in (-1, 1) for t in (-1, 1)]
    tower += [box(f'pl{i}', (0.4, 0.4, 0.035), (gx, 0, h), 'wood_light', 0.008, 1) for i, h in enumerate((0.62, 1.2, 1.76))]
    for i in range(3):
        for t in (-1, 1):
            tower.append(box(f'br{i}{t}', (0.42, 0.026, 0.035), (gx, t * W, 0.35 + i * 0.56), 'wood_honey', 0, rot=(0, 0.85 * (-1) ** i, 0)))
    join(tower, 'stage2_tower')

    third = [q for k, a in enumerate(SIDES) for q in jug(k, a)]
    third += [box('tp3', (RACK + 0.03, RACK + 0.03, 0.07), (0, 0, top), 'metal_soft', 0.01, 1)] + cone(0, 0, top + 0.035, 1)
    third += [cyl('fp', 0.012, 0.26, (0, 0, top + 0.84), 'metal_dark', verts=6, bevel=0), box('fl', (0.26, 0.014, 0.16), (0.14, 0, top + 0.89), 'fabric_teal', 0)]
    third += [torus('pw', 0.12, 0.028, (0, -RACK / 2 - 0.02, top - 0.24), 'gold', rot=(TAU / 4, 0, 0), major_seg=18, minor_seg=6)]
    parent(join(third, 'stage3_rocket'), flies)
    parent(cyl('stage3_window', 0.115, 0.03, (0, -RACK / 2 - 0.016, top - 0.24), 'lamp', verts=18, bevel=0, rot=(TAU / 4, 0, 0)), flies)
    join([cyl('mu', 0.045, 0.09, (gx - 0.06, -0.08, 1.823), 'mug', verts=12, bevel=0.006, segments=1), torus('mh', 0.03, 0.009, (gx - 0.06, -0.13, 1.823), 'mug', rot=(0, TAU / 4, 0), major_seg=10, minor_seg=5)], 'stage3_mug')
    return ['stage1_pad', 'stage1_cable', 'stage1_rocket', 'stage1_leds', 'stage1_cone_until3', 'stage2_rocket', 'stage2_leds', 'stage2_tower', 'stage3_rocket', 'stage3_window', 'stage3_mug']


def cone(x, y, z, s):
    """A traffic cone standing at z."""
    band = lambda n, h0, h1, m, o: cyl(n, (0.21 - 0.175 * h0 + o) * s, 0.66 * (h1 - h0) * s, (x, y, z + (0.05 + 0.66 * (h0 + h1) / 2) * s), m, verts=20, r2=(0.21 - 0.175 * h1 + o) * s, bevel=0)
    return [box('cb', (0.48 * s, 0.48 * s, 0.05 * s), (x, y, z + 0.025 * s), 'marker_orange', 0.012 * s, 1), band('co', 0, 1, 'marker_orange', 0), band('c1', 0.22, 0.42, 'paper', 0.006), band('c2', 0.58, 0.74, 'paper', 0.006)]


# The company customers trust: a lighthouse on a rock, with the customers as paper boats round it. The sign's two
# faces are screens: the game writes the time without an incident on them.
def boat(k, a, r, m, s=1.5):
    p = [prism(f'h{k}', [(-0.055, 0.07), (-0.022, 0), (0.022, 0), (0.055, 0.07)], 0.2, (0, 0, 0), m, 0), soft.outline(f't{k}', [(-0.075, 0.06), (0.075, 0.06), (0, 0.2)], 0.016, (0, 0, 0), m)]
    o = join(p, f'boat{k}')
    o.scale = (s, s, s)
    o.rotation_euler[2] = a + 1.2 + (k % 3) * 0.3
    o.location = (math.cos(a) * r, math.sin(a) * r, 0.045)
    return o


def lighthouse():
    base, high, bands = 0.26, 1.35, 5
    radius = lambda t: 0.33 - 0.12 * t
    band = lambda i: cyl(f'tw{i}', radius(i / bands), high / bands, (0, 0, base + (i + 0.5) * high / bands), 'fabric_teal' if i % 2 else 'paper', verts=24, r2=radius((i + 1) / bands), bevel=0)
    rock = [cyl('sea', 0.88, 0.05, (0, 0, 0.025), 'marker_blue', verts=32, bevel=0.012, segments=1), torus('foam', 0.55, 0.03, (0, 0, 0.05), 'paper', major_seg=24, minor_seg=5),
            cyl('rt', 0.42, 0.24, (0, 0, 0.14), 'floor_concrete_dark', verts=18, r2=0.36, bevel=0.03, segments=1)]
    for i in range(11):
        a, r, size = i * TAU / 11, (0.4, 0.43, 0.38)[i % 3], (0.19, 0.16, 0.2, 0.17)[i % 4]
        o = sphere(f'rk{i}', size, (math.cos(a) * r, math.sin(a) * r, 0.1), ('stone_joint', 'floor_concrete_dark', 'plastic_grey')[i % 3], subdiv=1, scale=(1, 1, 0.85))
        o.rotation_euler[2] = i
        rock.append(o)
    rock += [band(0)] + [box(f'dr{s}', (0.17, 0.05, 0.24), (0, s * 0.322, base + 0.12), 'wood_walnut', 0.02, 1) for s in (-1, 1)]
    join(rock, 'stage1_rock')
    sx, sy = 0.5, -0.66
    join([box('cp', (0.05, 0.04, 0.5), (sx, sy, 0.27), 'wood_dark', 0.008, 1), box('cs', (0.66, 0.05, 0.4), (sx, sy, 0.56), 'sign_green', 0.02)], 'stage1_sign')
    for s, name in ((-1, 'front'), (1, 'back')):
        plane(f'stage1_sign_{name}_screen', 0.6, 0.34, (sx, sy + s * 0.027, 0.56), 'paper', rot=(TAU / 4, 0, 0 if s < 0 else TAU / 2))
    # The bricks for the rest of it.
    t = base + high / bands
    join([cyl('top', 0.3, 0.03, (0, 0, t + 0.01), 'stone', verts=24, bevel=0)] + [box(f'br{i}', (0.15, 0.09, 0.075), (0.02 + (i % 3) * 0.02 - 0.08 * (i // 3 % 2), 0.02 * i, t + 0.065 + 0.078 * (i // 2)), ('paper', 'fabric_teal')[i % 2], 0.008, 1, rot=(0, 0, i * 0.6)) for i in range(5)], 'stage1_bricks_until2')

    tower = [band(i) for i in range(1, bands)] + [boat(k, a, 0.71, m) for k, (a, m) in enumerate([(-2.6, 'paper'), (0.35, 'duck_yellow'), (1.9, 'paper')])]
    join(tower, 'stage2_tower')
    windows = lambda m, d: [flat(f'wi{s}{i}', 0.09, 0.13, 0, radius(f) + d, base + f * high, a, m) for s, a in enumerate(SIDES) for i, f in enumerate((0.5, 0.8))]
    top = base + high
    join([cyl('tp', 0.23, 0.03, (0, 0, top + 0.01), 'stone', verts=24, bevel=0)] + windows('ink', 0), 'stage2_top_until3')

    head = windows('lamp', 0) + [boat(k, a, 0.71, m) for k, (a, m) in enumerate([(-0.3, 'fabric_rose'), (2.75, 'paper'), (1.1, 'paper')])]
    head += [cyl('ga', 0.33, 0.05, (0, 0, top + 0.025), 'metal_dark', verts=24, bevel=0), torus('gr', 0.31, 0.013, (0, 0, top + 0.19), 'metal_dark', major_seg=24, minor_seg=5)]
    ring = lambda i, n, r: (math.cos(i * TAU / n) * r, math.sin(i * TAU / n) * r)
    head += [box(f'gp{i}', (0.018, 0.018, 0.16), (*ring(i, 10, 0.31), top + 0.12), 'metal_dark', 0) for i in range(10)] + [box(f'lp{i}', (0.02, 0.02, 0.3), (*ring(i, 6, 0.18), top + 0.2), 'metal_dark', 0) for i in range(6)]
    head += [cyl('rf', 0.25, 0.24, (0, 0, top + 0.47), 'fabric_teal', verts=24, r2=0.03, bevel=0), uvsphere('kn', 0.045, (0, 0, top + 0.61), 'gold', seg=10, rings=6)]
    # A gull on the rail.
    head += [uvsphere('gb', 0.065, (0.3, -0.13, top + 0.25), 'paper', seg=10, rings=6, scale=(0.8, 1.2, 0.85)), uvsphere('gh', 0.04, (0.3, -0.2, top + 0.315), 'paper', seg=8, rings=6), cyl('gk', 0.014, 0.05, (0.3, -0.255, top + 0.31), 'marker_orange', verts=6, r2=0.002, bevel=0, rot=(TAU / 4, 0, 0))]
    join(head, 'stage3_head')
    turns = group('lamp', 0, 0, top + 0.19)
    # Two bright faces on a dark drum, so that it can be seen to turn.
    parent(join([cyl('la', 0.085, 0.22, (0, 0, top + 0.19), 'metal_dark', verts=12, bevel=0)] + [cyl(f'lf{s}', 0.09, 0.05, (0, s * 0.085, top + 0.19), 'lamp', verts=14, bevel=0, rot=(TAU / 4, 0, 0)) for s in (-1, 1)], 'stage3_lamp'), turns)
    return ['stage1_rock', 'stage1_sign', 'stage1_sign_front_screen', 'stage1_sign_back_screen', 'stage1_bricks_until2', 'stage2_tower', 'stage2_top_until3', 'stage3_head', 'stage3_lamp']


# Make software people love: a heart of pixels that gets bigger, with what fans send in at its foot. The biggest
# is in five rows and one last pixel, so that they can light up one after another. The plinth is round, so that
# the game can turn the heart to face the camera.
HEARTS = {1: ['.X.X.', 'XXXXX', '.XXX.', '..X..'],
          2: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
          3: ['.XX...XX.', 'XXXX.XXXX', 'XXXXXXXXX', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '...XXX...', '....X....']}
SHINE = {1: [(1, 1)], 2: [(1, 1), (1, 2), (2, 1)], 3: [(1, 1), (1, 2), (2, 1)]}
PIXEL, HEART_Z, LAST = 0.155, 0.44, (3, 8)
ROW = [5, 5, 4, 4, 3, 2, 1, 1]              # which of the five each line of the big one belongs to


def pixels(stage, pick=lambda r, c: True):
    rows = HEARTS[stage]
    n, mid = len(rows), (len(rows[0]) - 1) / 2
    return [box(f'x{r}{c}', (PIXEL * 0.97, 0.26, PIXEL * 0.97), ((c - mid) * PIXEL, 0, HEART_Z + (n - 1 - r) * PIXEL), 'paper' if (r, c) in SHINE[stage] else 'role_designer', 0.018, 1)
            for r in range(n) for c, ch in enumerate(rows[r]) if ch == 'X' and pick(r, c)]


def teddy(x, y, s, rz, m):
    p = [uvsphere('tb', 0.13, (0, 0, 0.12), m, seg=10, rings=6), uvsphere('th', 0.11, (0, -0.01, 0.3), m, seg=12, rings=7), uvsphere('tm', 0.048, (0, -0.1, 0.28), 'wood_light', seg=8, rings=5)]
    for q in (-1, 1):
        p += [uvsphere(f'te{q}', 0.042, (q * 0.08, 0, 0.39), m, seg=7, rings=4), uvsphere(f'ta{q}', 0.05, (q * 0.13, -0.03, 0.17), m, seg=7, rings=4), uvsphere(f'tl{q}', 0.06, (q * 0.09, -0.12, 0.05), m, seg=7, rings=4),
              sphere(f'ty{q}', 0.015, (q * 0.042, -0.108, 0.325), 'eye', subdiv=1)]
    return moved(p, f'teddy{x}', x, y, 0, s, rz)


def moved(parts, name, x, y, z, s, rz):
    o = join(parts, name)
    # Joined parts take the first one's place as their own: back to the floor they were built on.
    bpy.context.view_layer.update()
    o.data.transform(o.matrix_world)
    o.matrix_world.identity()
    o.scale = (s, s, s)
    o.rotation_euler[2] = rz
    o.location = (x, y, z)
    return o


def gift(x, y, z, w, h, m, r, rz):
    p = [box('g', (w, w, h), (0, 0, h / 2), m, 0.012, 1), box('g1', (w * 1.02, w * 0.18, h * 1.02), (0, 0, h / 2), r, 0), box('g2', (w * 0.18, w * 1.02, h * 1.02), (0, 0, h / 2), r, 0)]
    p += [torus(f'b{q}', w * 0.14, w * 0.05, (q * w * 0.14, 0, h + w * 0.08), r, rot=(TAU / 4, 0, 0), major_seg=8, minor_seg=4) for q in (-1, 1)]
    return moved(p, f'gift{x}{z}', x, y, z, 1, rz)


def flowers(x, y, s, pot):
    p = [lathe('v', [(0, 0), (0.05, 0), (0.078, 0.1), (0.062, 0.15), (0, 0.13)], (0, 0, 0), pot, steps=10), uvsphere('gr', 0.1, (0, 0, 0.2), 'leaf_dark', seg=8, rings=5, scale=(1, 1, 0.7))]
    p += [sphere(f'f{i}', 0.046, (math.cos(i * 2.4) * (0.02 + 0.013 * i), math.sin(i * 2.4) * (0.02 + 0.013 * i), 0.33 - 0.012 * i), ('role_designer', 'duck_yellow', 'paper', 'fabric_rose')[i % 4], subdiv=1) for i in range(7)]
    return moved(p, f'flowers{x}{y}', x, y, 0, s, 0)


def heart():
    plinth = [cyl('pl', 0.5, 0.12, (0, 0, 0.06), 'wood_walnut', verts=24, bevel=0.02, segments=1), cyl('pl2', 0.36, 0.24, (0, 0, 0.24), 'wall_cream', verts=24, bevel=0.03, segments=1), torus('ring', 0.36, 0.022, (0, 0, 0.35), 'gold', major_seg=24, minor_seg=5)]
    plinth += [box(f'plate{s}', (0.36, 0.02, 0.13), (0, s * 0.352, 0.22), 'gold', 0.008, 1) for s in (-1, 1)] + [flowers(-0.62, -0.32, 1.25, 'fabric_teal')]
    for i in range(4):                                  # fan mail
        o = box(f'e{i}', (0.17, 0.11, 0.012), (-0.36 + i * 0.13, -0.68 - (i % 2) * 0.06, 0.008 + 0.012 * i), 'paper_sheet', 0, rot=(0, 0, i * 0.7))
        plinth += [o, cyl(f's{i}', 0.02, 0.006, (o.location.x, o.location.y, o.location.z + 0.008), 'role_designer', verts=8, bevel=0)]
    join(plinth, 'stage1_plinth')
    # The pixels still to come, in a heap beside it.
    join([box(f'l{i}', (PIXEL,) * 3, (0.68 + (i % 2) * 0.03, 0.12 - (i % 3) * 0.19 if i < 3 else -0.02, PIXEL / 2 + (i // 3) * PIXEL), 'role_designer', 0.018, 1, rot=(0, 0, i * 0.5)) for i in range(5)], 'stage1_heap_until3')

    beats = group('heart', 0, 0, HEART_Z + 3.5 * PIXEL)
    parent(join(pixels(1), 'stage1_heart_until2'), beats)
    parent(join(pixels(2), 'stage2_heart_until3'), beats)
    for k in range(1, 6):
        parent(join(pixels(3, lambda r, c: ROW[r] == k and (r, c) != LAST), f'stage3_row{k}'), beats)
    parent(join(pixels(3, lambda r, c: (r, c) == LAST), 'stage3_last_pixel'), beats)
    crown = [cyl('cb', 0.15, 0.07, (0, 0, 0.035), 'gold', verts=16, bevel=0)] + [cyl(f'cr{i}', 0.05, 0.16, (math.cos(i * TAU / 6) * 0.115, math.sin(i * TAU / 6) * 0.115, 0.14), 'gold', verts=6, r2=0.006, bevel=0) for i in range(6)]
    crown = moved(crown, 'stage3_crown', -2.5 * PIXEL, 0, HEART_Z + 7.5 * PIXEL, 1, 0)
    crown.rotation_euler[1] = -0.2
    parent(crown, beats)

    join([teddy(0.42, -0.62, 1.0, 0.3, 'wood_honey'), flowers(-0.66, 0.12, 1.4, 'fabric_mustard'), gift(-0.76, -0.76, 0, 0.24, 0.2, 'fabric_teal', 'duck_yellow', 0.4)], 'stage2_gifts')
    join([teddy(0.74, -0.18, 1.25, 0.45, 'paper_loose'), gift(0.8, -0.76, 0, 0.27, 0.22, 'fabric_mustard', 'role_designer', -0.3), gift(0.3, 0.72, 0, 0.32, 0.26, 'role_sales', 'paper', 0.2), gift(0.3, 0.72, 0.26, 0.22, 0.18, 'fabric_teal', 'paper', 0.7), flowers(-0.3, 0.7, 1.3, 'fabric_teal')], 'stage3_gifts')
    return ['stage1_plinth', 'stage1_heap_until3', 'stage1_heart_until2', 'stage2_heart_until3', *(f'stage3_row{k}' for k in range(1, 6)), 'stage3_last_pixel', 'stage3_crown', 'stage2_gifts', 'stage3_gifts']


# A place where people grow: a sapling beside a height chart, then a tree with a bench round it, then a big one
# with an office up in it. Each of its four walls has a window a head can pop up in, dark behind.
def crown_of(cs, tufts=9):
    p = []
    for i, (x, y, z, r) in enumerate(cs):
        p.append(sphere(f'c{i}', r, (x, y, z), ('leaf', 'leaf_dark', 'leaf_light')[i % 3], subdiv=2, scale=(1, 1, 0.82)))
        for k in range(tufts):                          # leaves that lie on it, not spikes
            a, h = k * 2.4 + i, 0.95 - 1.5 * (k + 0.5) / tufts
            q = math.sqrt(max(0, 1 - h * h))
            p.append(soft.leaf(f'l{i}_{k}', (x + math.cos(a) * q * r * 0.8, y + math.sin(a) * q * r * 0.8, z + h * r * 0.78), a, math.radians(38 * h + 12), r * 0.62, r * 0.42, math.radians(75), ('leaf_light', 'leaf', 'leaf')[(i + k) % 3], stations=2))
    return p


HOUSE_H = 0.75                              # high enough for a head between the sill and the board over the window


def house(z):
    """The office in the tree, its floor at z: four walls with an opening each, round a dark room."""
    W, H, T, win, sill = 0.98, HOUSE_H, 0.05, 0.52, 0.13
    p = [box('fl', (W - 0.06, W - 0.06, 0.03), (0, 0, z + 0.02), 'ink', 0)]
    for s, a in enumerate(SIDES):
        d = W / 2 - T / 2
        side = (W - win) / 2
        for q in (-1, 1):
            p.append(wall(f'wp{s}{q}', side, T, H, q * (win + side) / 2, d, z + H / 2, a, 'wood_light'))
        p += [wall(f'ws{s}', win, T, sill, 0, d, z + sill / 2, a, 'wood_light'), wall(f'wt{s}', win, T, 0.07, 0, d, z + H - 0.035, a, 'wood_light'),
              wall(f'wl{s}', win + 0.08, 0.1, 0.035, 0, d + 0.035, z + sill, a, 'fabric_teal')]
        # The inside of a wall is dark, so that a window shows a room and not the boards behind.
        p += [wall(f'ip{s}{q}', side - T, 0.012, H - 0.04, q * (win + side - T) / 2, d - T / 2 - 0.007, z + H / 2, a, 'ink') for q in (-1, 1)] + [wall(f'is{s}', win, 0.012, sill - 0.03, 0, d - T / 2 - 0.007, z + sill / 2 + 0.01, a, 'ink')]
    return p


def wall(name, w, t, h, x, y, z, a, material):
    o = box(name, (w, t, h), (0, 0, 0), material, 0)
    o.rotation_euler = (0, 0, a)
    o.location = (x * math.cos(a) + y * math.sin(a), x * math.sin(a) - y * math.cos(a), z)
    return o


def tree():
    tub = [lathe('tub', [(0, 0), (0.46, 0), (0.48, 0.02), (0.54, 0.3), (0.54, 0.34), (0.49, 0.34), (0.48, 0.3), (0, 0.3)], (0, 0, 0), 'pot_terracotta', steps=24), cyl('soil', 0.485, 0.02, (0, 0, 0.303), 'soil', verts=24, bevel=0),
           torus('b', 0.505, 0.02, (0, 0, 0.12), 'pot_cream', major_seg=24, minor_seg=4)]
    # The height chart, as on a kitchen door frame, with a name at every height.
    cx, cy, high = -0.86, 0.1, 1.62
    tub += [box('rul', (0.16, 0.035, high), (cx, cy, high / 2), 'wood_light', 0.008, 1), box('rf', (0.26, 0.2, 0.05), (cx, cy, 0.025), 'wood_dark', 0.01, 1)]
    for s in (-1, 1):
        tub += [box(f'm{s}{i}', (0.09 if i % 2 else 0.14, 0.008, 0.016), (cx, cy + s * 0.02, 0.2 + i * 0.12), 'ink', 0) for i in range(12)]
    tub += [box(f'n{i}', (0.19, 0.05, 0.05), (cx + 0.05, cy, h), m, 0) for i, (h, m) in enumerate([(0.52, 'role_designer'), (0.75, 'role_engineer'), (0.98, 'role_support')])]
    join(tub, 'stage1_tub')
    sapling = [soft.pipe('tr', [(0, 0, 0.3), (0.03, 0, 0.6), (0, 0, 0.95)], [0.035, 0.028, 0.016], 'wood_dark', 70), cyl('st', 0.014, 0.75, (0.09, 0, 0.65), 'wood_light', verts=6, bevel=0), torus('ti', 0.055, 0.01, (0.05, 0, 0.8), 'fabric_rose', major_seg=10, minor_seg=4)]
    sapling += [soft.leaf(f'l{i}', (0.01, 0, 0.66 + i * 0.028), i * 2.4, math.radians(25 + i * 5), 0.27, 0.17, math.radians(50), ('leaf', 'leaf_light', 'leaf_dark')[i % 3], stations=3) for i in range(12)]
    sapling += [cyl('can', 0.09, 0.17, (0.72, -0.35, 0.085), 'fabric_teal', verts=14, bevel=0.01, segments=1), soft.pipe('sp', [(0.72, -0.43, 0.05), (0.72, -0.55, 0.17)], [0.022, 0.016], 'fabric_teal', 40), torus('hd', 0.07, 0.013, (0.72, -0.26, 0.12), 'fabric_teal', rot=(0, TAU / 4, 0), major_seg=12, minor_seg=5)]
    join(sapling, 'stage1_sapling_until2')

    bench = torus('be', 0.66, 0.075, (0, 0, 0), 'wood_honey', major_seg=28, minor_seg=6)
    bench.scale = (1, 1, 0.45)
    bench.location = (0, 0, 0.31)
    join([bench] + [cyl(f'bl{i}', 0.03, 0.29, (math.cos((i + 0.5) * TAU / 6) * 0.66, math.sin((i + 0.5) * TAU / 6) * 0.66, 0.145), 'wood_dark', verts=8, bevel=0) for i in range(6)]
         + [box(f'n2{i}', (0.19, 0.05, 0.05), (cx + 0.05, cy, h), m, 0) for i, (h, m) in enumerate([(1.2, 'role_marketer'), (1.45, 'role_sales')])], 'stage2_bench')
    young = [soft.pipe('tr', [(0, 0, 0.28), (0.04, 0.02, 0.7), (0, 0, 1.25)], [0.1, 0.075, 0.05], 'wood_dark', 160)]
    join(young + crown_of([(0, 0, 1.62, 0.34), (0.32, -0.05, 1.4, 0.26), (-0.3, 0.03, 1.42, 0.27), (0.03, -0.2, 1.38, 0.24), (0, 0.22, 1.42, 0.25)], 7), 'stage2_tree_until3')

    deck = 1.24
    big = [soft.pipe('tr', [(0, 0, 0.28), (0.05, 0.03, 0.75), (0, 0, deck)], [0.2, 0.14, 0.16], 'wood_dark', 220)]
    big += [box('deck', (1.34, 1.34, 0.05), (0, 0, deck), 'wood_honey', 0.012, 1)] + house(deck + 0.025)
    for i in range(4):                                  # struts from the trunk to the corners of the deck
        a = (i + 0.5) * TAU / 4
        big.append(soft.pipe(f'st{i}', [(math.cos(a) * 0.1, math.sin(a) * 0.1, 0.82), (math.cos(a) * 0.72, math.sin(a) * 0.72, deck - 0.03)], [0.045, 0.035], 'wood_dark', 40))
    roof, eaves = deck + 0.025 + HOUSE_H, 0.62
    big.append(lathe('roof', [(0, 0.02), (eaves * math.sqrt(2), 0), (eaves * math.sqrt(2), 0.04), (0.2, 0.4), (0, 0.4)], (0, 0, roof), 'fabric_terracotta', steps=4))
    soft.crisp(big[-1], 20).rotation_euler[2] = TAU / 8
    big += [box(f'ld{s}', (0.035, 0.035, 1.42), (0.47 + s * 0.12, -0.79, 0.66), 'wood_honey', 0, rot=(-0.12, 0, 0)) for s in (-1, 1)] + [box(f'rg{i}', (0.26, 0.03, 0.035), (0.47, -0.868 + i * 0.0228, 0.12 + i * 0.19), 'wood_honey', 0) for i in range(7)]
    big += [box('sg', (0.62, 0.03, 0.16), (-0.24, -0.685, deck + 0.0), 'paper_sheet', 0.01, 1), lettering('sgt', 'CORNER OFFICE', (-0.24, -0.703, deck + 0.0), 0.068)]
    big += crown_of([(x, y, roof + up, r) for x, y, up, r in [(0, 0.05, 0.52, 0.42), (0.42, 0.1, 0.32, 0.31), (-0.42, 0.12, 0.34, 0.32), (0.05, 0.45, 0.3, 0.3), (0.02, -0.32, 0.36, 0.26)]], 8)
    join(big, 'stage3_treehouse')
    join([sphere(f'la{i}', 0.055, (sx * 0.62, sy * 0.62, deck - 0.12), 'lamp', subdiv=1) for i, (sx, sy) in enumerate([(-1, -1), (1, -1), (1, 1), (-1, 1)])], 'stage3_lanterns')
    return ['stage1_tub', 'stage1_sapling_until2', 'stage2_bench', 'stage2_tree_until3', 'stage3_treehouse', 'stage3_lanterns']


# What hangs on the wall for each one that is finished: its shape in gold on a wooden shield, the middle of the
# shield's back at the origin.
SHIELD = [(0, -0.33), (0.15, -0.24), (0.24, -0.1), (0.26, 0.08), (0.26, 0.3), (-0.26, 0.3), (-0.26, 0.08), (-0.24, -0.1), (-0.15, -0.24)]


def trophy(kind, field, relief):
    p = [soft.outline('b', SHIELD, 0.035, (0, -0.018, 0), 'wood_walnut', 0.008), soft.outline('f', [(x * 0.84, z * 0.84) for x, z in SHIELD], 0.012, (0, -0.04, 0), field)]
    return join(p + relief, f'trophy_{kind}')


def disc(name, r, x, z, m='gold', t=0.03, r2=None):
    return cyl(name, r, t, (x, -0.046 - t / 2, z), m, verts=16, bevel=0, r2=r2, rot=(TAU / 4, 0, 0))


def cut(name, pts, m='gold', t=0.03, y=0):
    return soft.outline(name, pts, t, (0, -0.046 - t / 2 - y, 0), m)


def trophies():
    px, rows = 0.066, HEARTS[1]
    trophy('heart', 'role_designer', [box(f'x{r}{c}', (px * 0.94, 0.035, px * 0.94), ((c - 2) * px, -0.062, 0.12 - r * px), 'gold', 0.008, 1) for r in range(4) for c, ch in enumerate(rows[r]) if ch == 'X'])
    trophy('tree', 'leaf_dark', [cut('t', [(-0.045, -0.16), (0.045, -0.16), (0.025, 0.02), (-0.025, 0.02)], t=0.022)] + [disc(f'c{i}', r, x, z, t=0.03 + 0.004 * i) for i, (x, z, r) in enumerate([(-0.08, 0.04, 0.075), (0.08, 0.04, 0.075), (0, 0.12, 0.095)])])
    trophy('rocket', 'marker_blue', [cut('b', [(-0.055, -0.1), (0.055, -0.1), (0.055, 0.1), (0, 0.22), (-0.055, 0.1)], t=0.04), cut('l', [(-0.055, -0.13), (-0.055, 0), (-0.125, -0.07), (-0.125, -0.15)], t=0.022), cut('r', [(0.125, -0.15), (0.125, -0.07), (0.055, 0), (0.055, -0.13)], t=0.022),
                                      disc('w', 0.03, 0, 0.06, 'fabric_teal', 0.05), cut('fl', [(-0.035, -0.1), (0, -0.19), (0.035, -0.1)], 'duck_yellow', 0.022)])
    band = lambda z: 0.062 - 0.1 * (z + 0.15)
    trophy('lighthouse', 'fabric_teal', [cut(f'b{i}', [(-band(z), z), (band(z), z), (band(z + 0.062), z + 0.062), (-band(z + 0.062), z + 0.062)], 'paper' if i % 2 else 'gold', 0.03) for i, z in enumerate((-0.15, -0.088, -0.026, 0.036))]
           + [cut('g', [(-0.065, 0.098), (0.065, 0.098), (0.065, 0.115), (-0.065, 0.115)], t=0.04), cut('la', [(-0.032, 0.115), (0.032, 0.115), (0.032, 0.165), (-0.032, 0.165)], 'lamp', 0.03), cut('rf', [(-0.055, 0.165), (0.055, 0.165), (0, 0.225)], t=0.04)]
           + [cut(f'ra{s}', [(s * 0.05, 0.13), (s * 0.17, 0.17), (s * 0.17, 0.11)][::s], 'duck_yellow', 0.014) for s in (-1, 1)])
    names = [f'trophy_{k}' for k in ('heart', 'tree', 'rocket', 'lighthouse')]
    for i, n in enumerate(names):                       # side by side in the file; the game hangs one at a time
        bpy.data.objects[n].location.x += (i - 1.5) * 0.65
    return names


KINDS = dict(rocket=rocket, lighthouse=lighthouse, heart=heart, tree=tree, trophies=trophies)
if __name__ == '__main__':
    only = args()[args().index('--only') + 1].split(',') if '--only' in args() else list(KINDS)
    for kind in only:
        reset()
        require_parts(KINDS[kind]())
        # The budget is for what stands there at the last stage: the parts that have gone by then come on top.
        gone = sum(tris(o) for o in bpy.context.scene.objects if o.type == 'MESH' and '_until' in o.name)
        export(os.path.join(os.path.dirname(os.path.abspath(out_path())), f'ambition_{kind}.glb'), budget=BUDGET + gone)
