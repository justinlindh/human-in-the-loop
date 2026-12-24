"""What somebody who has left leaves on their desk: left_duck, left_cactus and left_globe, written beside
the --out path. Larger than life, so each reads from across the office; the footprint fits a desk's corner."""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import numpy as np
from sculpt import Field, ellipsoid, rot, tube

BUDGET = 2000


def sculpted(name, lo, hi, tris, material, shapes, voxel=0.004):
    """Shapes blended into one solid: each is (field, blend width)."""
    f = Field(lo, hi, voxel)
    for shape, k in shapes:
        f.add(shape, k)
    return f.mesh(name, tris, mat(material))


def duck():
    """A bath duck: a round body with a flicked tail, a big head and an orange beak."""
    head = (0, -0.018, 0.176)
    body = sculpted('body', (-0.13, -0.15, -0.02), (0.13, 0.16, 0.26), 620, 'duck_yellow', [
        (ellipsoid((0, 0.005, 0.066), (0.09, 0.093, 0.068)), 0),
        (tube([(0, 0.062, 0.088), (0, 0.094, 0.14)], [0.042, 0.014]), 0.03),
        (ellipsoid(head, (0.074, 0.071, 0.069)), 0.022),
        *[(ellipsoid((s * 0.084, 0.02, 0.08), (0.018, 0.054, 0.034), rot(rx=-14, rz=-s * 4)), 0.008) for s in (-1, 1)],
    ])
    beak = sculpted('beak', (-0.06, -0.17, 0.12), (0.06, -0.06, 0.2), 150, 'marker_orange', [
        (ellipsoid((0, -0.09, 0.17), (0.042, 0.034, 0.014), rot(rx=12)), 0),
        (ellipsoid((0, -0.087, 0.154), (0.034, 0.028, 0.012), rot(rx=-8)), 0.004),
    ], voxel=0.003)
    eyes = [uvsphere(f'eye{s}', 0.015, (s * 0.038, -0.074, 0.2), 'eye', seg=10, rings=7) for s in (-1, 1)]
    return [body, beak, *eyes]


def cactus():
    """A cactus with two raised arms and a pink flower, in a teal pot."""
    pot = [lathe('pot', [(0, 0), (0.058, 0), (0.063, 0.006), (0.078, 0.084), (0.078, 0.088)], (0, 0, 0), 'fabric_teal', steps=20),
           lathe('rim', [(0.07, 0.08), (0.088, 0.08), (0.091, 0.086), (0.091, 0.106), (0.087, 0.112), (0.07, 0.112), (0.066, 0.104)], (0, 0, 0), 'fabric_teal', steps=20),
           cyl('soil', 0.07, 0.01, (0, 0, 0.099), 'soil', verts=20, bevel=0)]

    def ribbed(p):
        # Shallow grooves down the trunk and the arms.
        return 0.0035 * np.cos(np.arctan2(p[..., 1], p[..., 0]) * 9)
    trunk = tube([(0, 0, 0.09), (0, 0, 0.292)], [0.049, 0.044])
    shape = lambda p: trunk(p) - ribbed(p)
    shape.box = trunk.box
    plant = sculpted('plant', (-0.13, -0.08, 0.07), (0.13, 0.08, 0.36), 720, 'leaf', [
        (shape, 0),
        (tube([(-0.03, 0, 0.172), (-0.09, 0, 0.18), (-0.092, 0, 0.25)], [0.022, 0.025, 0.022], 0.01), 0.012),
        (tube([(0.03, 0, 0.206), (0.085, 0, 0.214), (0.087, 0, 0.274)], [0.02, 0.023, 0.02], 0.01), 0.012),
    ])
    # Pale tufts in rows, enough to say prickly at a glance.
    tufts = []
    for i in range(9):
        a = i * math.tau / 9 + math.pi / 9
        for k in range(3):
            z = 0.145 + k * 0.058 + (i % 2) * 0.028
            r = 0.0475 - (z - 0.09) * 0.02
            tufts.append(sphere(f't{i}{k}', 0.0062, (math.cos(a) * r, math.sin(a) * r, z), 'paper', subdiv=1))
    flower = [sphere(f'petal{i}', 0.017, (math.cos(i * math.tau / 5) * 0.02, math.sin(i * math.tau / 5) * 0.02, 0.341), 'fabric_rose', subdiv=1, scale=(1, 1, 0.7)) for i in range(5)]
    flower.append(sphere('heart', 0.011, (0, 0, 0.35), 'duck_yellow', subdiv=1))
    return [*pot, plant, *tufts, *flower]


def globe():
    """A snow globe: a little house and a fir in the snow under glass, on a dark wooden foot."""
    foot = lathe('foot', [(0, 0), (0.088, 0), (0.093, 0.006), (0.09, 0.026), (0.077, 0.036), (0.074, 0.052), (0.068, 0.056), (0, 0.056)], (0, 0, 0), 'wood_walnut', steps=24)
    band = torus('band', 0.0755, 0.006, (0, 0, 0.05), 'gold', major_seg=24, minor_seg=6)
    c, r = 0.142, 0.096
    # The snow fills the bottom of the ball, a hair inside the glass, and lies a little higher in the middle.
    drift = Field((-0.1, -0.1, 0.04), (0.1, 0.1, 0.15), 0.004)
    drift.add(ellipsoid((0, 0, c), (r - 0.005,) * 3)).keep(ellipsoid((0, 0, 0.02), (0.24, 0.24, 0.084)), 0.004)
    snow = drift.mesh('snow', 220, mat('paper'))
    fir = [cyl(f'fir{i}', w, h, (0.036, 0.008, z), 'leaf_dark', verts=10, bevel=0, r2=w * 0.12) for i, (w, h, z) in enumerate([(0.043, 0.06, 0.128), (0.035, 0.052, 0.162), (0.024, 0.046, 0.193)])]
    house = [box('house', (0.058, 0.05, 0.044), (-0.034, -0.008, 0.12), 'paper', bevel=0.003),
             prism('roof', [(-0.04, 0.138), (0.04, 0.138), (0, 0.18)], 0.064, (-0.034, -0.008, 0), 'marker_orange', bevel=0.003),
             box('door', (0.018, 0.004, 0.028), (-0.034, -0.0335, 0.114), 'duck_yellow', bevel=0)]
    flakes = [sphere(f'flake{i}', 0.0062, p, 'paper', subdiv=1) for i, p in enumerate([(-0.058, 0.03, 0.18), (-0.018, -0.045, 0.194), (0.008, 0.03, 0.216), (0.05, -0.046, 0.166), (-0.03, 0.0, 0.212), (0.008, -0.066, 0.146), (0.07, -0.03, 0.146)])]
    solid = join([foot, band, snow, *fir, *house, *flakes], 'left_globe')
    dome = uvsphere('left_globe_glass', r, (0, 0, c), 'glass_blue', seg=24, rings=14)
    # The part of the glass inside the foot would show through it.
    cut_below(dome, 0.054)
    return solid


def cut_below(o, z):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(o.data)
    low = [v for v in bm.verts if (o.matrix_world @ v.co).z < z - 0.012]
    bmesh.ops.delete(bm, geom=low, context='VERTS')
    bm.to_mesh(o.data)
    bm.free()


folder = os.path.dirname(os.path.abspath(out_path()))
for name, build, size in (('left_duck', duck, 1.4), ('left_cactus', cactus, 1.25), ('left_globe', globe, 1.35)):
    reset()
    parts = build()
    if isinstance(parts, list):
        join(parts, name)
    scale_all(size)
    export(os.path.join(folder, f'{name}.glb'), budget=BUDGET)
