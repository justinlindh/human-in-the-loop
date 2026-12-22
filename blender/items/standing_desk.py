"""Office shop: standing_desk. l1 box on a desk, l2 motorized desk, l3 treadmill desk."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
from soft import settle, slab, squash

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}


def l1():
    parts = soft.desk('d_', 0, 0.1, W=1.2, pad=False)
    parts.append(slab('box', 0.46, 0.34, 0.26, 0.02, (0.05, 0.12, 0.745), 'cardboard', bevel=0.01, n=2))
    parts.append(box('tape', (0.46, 0.06, 0.004), (0.05, 0.12, 0.877), 'wood_light', bevel=0))
    parts += soft.laptop('l_', 0.05, 0.1, 0.879, screen='standing_screen')
    parts += soft.mug('m', -0.45, 0.0, 0.616)
    return parts


def motor_desk(H=0.82):
    W, D, T = 1.35, 0.72, 0.05
    parts = [
        slab('top', W, D, T, 0.08, (0, 0.1, H - T / 2), 'wood_light', bevel=0.016, segments=2, n=5),
        box('beam', (W - 0.3, 0.06, 0.05), (0, 0.1, H - T - 0.04), 'metal_dark', bevel=0),
        slab('keypad', 0.12, 0.05, 0.03, 0.012, (0.45, 0.1 - D / 2 - 0.01, H - T - 0.02), 'plastic_charcoal', bevel=0, n=2),
        slab('mat', 0.62, 0.28, 0.006, 0.03, (0.04, -0.08, H + 0.001), 'plastic_grey', bevel=0),
    ]
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.16)
        parts += [
            slab(f'col_lo{sx}', 0.085, 0.065, 0.4, 0.02, (x, 0.1, 0.22), 'metal_dark', bevel=0.01, n=2),
            slab(f'col_hi{sx}', 0.065, 0.048, H - 0.42, 0.016, (x, 0.1, 0.42 + (H - 0.47) / 2), 'metal_soft', bevel=0, n=2),
            slab(f'foot{sx}', 0.085, D - 0.04, 0.05, 0.04, (x, 0.1, 0.025), 'metal_dark', bevel=0.014),
        ]
    parts += soft.monitor('m_', 0, 0.3, H, screen='standing_screen')
    parts += settle(squash(soft.rosette('pp', 6), 0.45, 0.45, 0.45), -0.52, 0.25, H)
    return parts


def l2():
    return motor_desk() + [slab('floor_mat', 0.9, 0.5, 0.02, 0.07, (0, -0.45, 0.01), 'fabric_slate', bevel=0.008)]


def l3():
    parts = motor_desk(H=0.96) + [
        slab('tread_frame', 0.8, 1.2, 0.12, 0.09, (0, -0.55, 0.06), 'metal_soft', bevel=0.025, segments=2, n=4),
        slab('belt', 0.62, 1.1, 0.02, 0.03, (0, -0.55, 0.125), 'plastic_charcoal', bevel=0, n=2),
        slab('motor', 0.76, 0.22, 0.16, 0.06, (0, 0.02, 0.08), 'plastic_charcoal', bevel=0.025, segments=2),
    ]
    for sx in (-1, 1):
        parts.append(slab(f'rail{sx}', 0.04, 0.84, 0.04, 0.018, (sx * 0.36, -0.55, 0.2), 'metal_soft', bevel=0.012))
    return parts


for lvl, fn in ((1, l1), (2, l2), (3, l3)):
    reset()
    join(fn(), f'standing_desk_l{lvl}')
    if lvl == 3:
        box('standing_desk_led', (0.08, 0.01, 0.03), (0, -0.096, 0.09), 'led', bevel=0)
    require_parts(['standing_screen'])
    export(tier_path(lvl), budget=BUDGET[lvl])
