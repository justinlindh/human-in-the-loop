"""Office shop: nap_pod. l1 bean bag, l2 couch with blanket, l3 sleep pod with an open glass canopy."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
from sculpt import Field, ellipsoid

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


def l2():
    # The pillow is at +x, the end away from the default camera when the item is not turned, so a
    # sleeper's face shows. The pod's is too.
    parts = soft.couch('c_', 0, 0.1, W=1.55, fabric='fabric_sage', pillow='fabric_terracotta', throw=None, blanket='fabric_mustard', head=1)
    parts += soft.side_table('t_', 1.05, 0.1)
    parts += soft.mug('m', 1.05, 0.1, 0.48)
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
join(l2(), 'nap_pod_l2'); export(tier_path(2), budget=BUDGET[2])
reset()
parts = l3()
parts += l3_canopy()
join(parts, 'nap_pod_l3')
box('nap_pod_glow', (1.6, 0.02, 0.025), (0, -0.4, 0.2), 'neon_cyan', bevel=0)
box('nap_pod_screen_glow', (0.16, 0.01, 0.12), (1.08, -0.305, 0.42), 'neon_cyan', bevel=0)
export(tier_path(3), budget=BUDGET[3])
