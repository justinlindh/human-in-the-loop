"""Office shop: library. l1 bookshelf, l2 bookshelf and armchair, l3 reading nook with lamp and rug."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import kit
import soft

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}


def l1():
    return soft.bookshelf('b_', 0, 0.3)


def l2():
    parts = soft.bookshelf('b_', -0.45, 0.3)
    parts += soft.armchair('a_', 0.55, -0.1, rz=math.radians(-25))
    parts += soft.side_table('t_', 0.1, -0.45, r=0.18, h=0.45)
    parts += soft.pile('sb', 0.1, -0.45, 0.45, seed=5)
    return parts


def l3():
    parts = soft.bookshelf('b1', -0.55, 0.3, W=0.9, H=1.9, seed=11) + soft.bookshelf('b2', 0.4, 0.3, W=0.9, H=1.9, seed=17)
    for i, (r, m) in enumerate(((0.75, 'rug_teal'), (0.67, 'pot_cream'), (0.63, 'rug_teal'))):
        parts.append(cyl(f'rug{i}', r, 0.012 + i * 0.003, (0.1, -0.4, 0.006 + i * 0.0015), m, verts=28, bevel=0))
    parts += soft.armchair('a_', 0.35, -0.45, rz=math.radians(-20), fabric='fabric_mustard', tris=460)
    parts.append(soft.pad('ottoman', (0.25, -1.0, 0.135), (0.21, 0.18, 0.115), 'fabric_mustard', 160, n=3.6, puff=0.08, voxel=0.008))
    parts += soft.side_table('t_', -0.35, -0.55, r=0.2, h=0.46)
    parts += soft.pile('sb', -0.38, -0.52, 0.46, seed=8)
    parts += soft.mug('m', -0.22, -0.64, 0.46)
    parts += kit.floor_lamp('fl_', 0.95, -0.2, h=1.55)
    return parts


for lvl, fn in ((1, l1), (2, l2), (3, l3)):
    reset()
    join(fn(), f'library_l{lvl}')
    export(tier_path(lvl), budget=BUDGET[lvl])
