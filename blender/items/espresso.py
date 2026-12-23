"""Office shop: espresso. l1 filter machine on a cart, l2 lever machine and grinder, l3 coffee bar."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import kit
import soft
from soft import front, slab

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}


def l1():
    parts = []
    for z in (0.14, 0.62):
        parts.append(slab(f'shelf{z}', 0.74, 0.47, 0.04, 0.06, (0, 0.1, z), 'wood_honey', bevel=0.013, segments=1, n=4))
    for sx in (-1, 1):
        parts.append(soft.pipe(f'hoop{sx}', [(sx * 0.33, -0.09, 0.06), (sx * 0.33, -0.09, 0.7), (sx * 0.33, 0.1, 0.76), (sx * 0.33, 0.29, 0.7), (sx * 0.33, 0.29, 0.06)], [0.015] * 5, 'metal_dark', 170, k=0.02, voxel=0.005))
        for sy in (-0.09, 0.29):
            parts.append(cyl(f'wheel{sx}{sy}', 0.045, 0.03, (sx * 0.33, sy, 0.045), 'plastic_charcoal', verts=12, bevel=0, rot=(0, math.pi / 2, 0)))
    parts += soft.drip_maker('d_', -0.13, 0.12, 0.64, body='fabric_teal')
    parts += [
        lathe('cups', [(0.034, 0), (0.044, 0.2), (0.001, 0.2)], (0.2, 0.22, 0.64), 'paper_sheet', steps=12),
        slab('sugar', 0.1, 0.1, 0.1, 0.03, (0.07, 0.24, 0.69), 'rug_mustard', bevel=0.012),
        slab('crate', 0.32, 0.26, 0.2, 0.03, (0.08, 0.1, 0.26), 'cardboard', bevel=0.012, n=2),
        front('crate_label', 0.16, 0.08, 0.006, 0.012, 0.08, -0.032, 0.27, 'paper_sheet'),
    ]
    parts += soft.mug('m1', 0.12, -0.02, 0.64) + soft.mug('m2', 0.24, 0.04, 0.64, 'rug_mustard')
    return parts


def l2():
    parts = soft.counter('c_', 0, 0.2, W=1.1)
    parts += soft.espresso_machine('e_', -0.2, 0.2, 0.845, body='metal_soft')
    parts += soft.grinder('g_', 0.2, 0.25, 0.845)
    parts += soft.mug('m1', 0.38, 0.08, 0.845) + soft.mug('m2', 0.44, 0.22, 0.845)
    parts.append(slab('knock', 0.12, 0.14, 0.1, 0.03, (0.35, 0.3, 0.895), 'plastic_charcoal', bevel=0.012))
    return parts


def l3():
    parts = soft.counter('c_', 0, 0.2, W=1.9, body='metal_soft', top='wood_walnut', doors=4)
    parts += soft.espresso_machine('e_', -0.35, 0.22, 0.845, s=1.15, body='metal_soft', groups=2)
    parts += soft.grinder('g1', 0.3, 0.28, 0.845, s=1.1, body='metal_dark')
    parts += soft.grinder('g2', 0.5, 0.28, 0.845, s=1.1, body='metal_dark')
    return parts + kit.stool('s1', -0.55, -0.55) + kit.stool('s2', 0.25, -0.55)


def l3_hung():
    """A shelf with a row of cups and a menu board, on the wall behind the bar: the office takes this
    object down with that wall."""
    parts = []
    parts.append(slab('backshelf', 1.7, 0.18, 0.035, 0.03, (0, 0.42, 1.55), 'wood_walnut', bevel=0.01))
    for sx in (-0.7, 0.7):
        parts.append(box(f'bracket{sx}', (0.03, 0.14, 0.12), (sx, 0.44, 1.49), 'metal_dark', bevel=0.006, segments=1))
    for i in range(7):
        parts.append(cyl(f'sm{i}', 0.03, 0.09, (-0.6 + i * 0.2, 0.4, 1.6135), 'mug' if i % 3 else 'fabric_teal', verts=10, bevel=0, r2=0.04))
    parts.append(front('menu', 0.5, 0.34, 0.03, 0.04, 0.5, 0.47, 1.9, 'plastic_charcoal', bevel=0.01))
    for i in range(3):
        parts.append(box(f'menul{i}', (0.3 - i * 0.05, 0.004, 0.02), (0.45, 0.452, 1.98 - i * 0.07), 'mug', bevel=0))
    return parts


for lvl, fn in ((1, l1), (2, l2), (3, l3)):
    reset()
    join(fn(), f'espresso_l{lvl}')
    if lvl == 3:
        join(l3_hung(), 'espresso_l3_hung')
    export(tier_path(lvl), budget=BUDGET[lvl])
