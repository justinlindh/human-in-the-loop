"""Office shop: monitoring_wall. l1 a screen on a wooden easel with a desk, l2 a wall display over a sideboard, l3 a tiled video wall."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
from soft import slab

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}


def leg(name, a, b, r):
    """A tapered round leg from a at the top to b on the floor."""
    from mathutils import Vector
    a, b = Vector(a), Vector(b)
    return cyl(name, r, (a - b).length, tuple((a + b) / 2), 'wood_honey', verts=10, bevel=0, r2=r * 0.75, rot=tuple((a - b).to_track_quat('Z', 'Y').to_euler()))


def l1():
    parts = soft.display('wall', 1.1, 0.64, 0, 0.27, 1.1, r=0.07, t=0.075, edge=0.05, bevel=0.016, n=4)
    parts.append(slab('ledge', 0.8, 0.12, 0.035, 0.04, (0, 0.28, 0.762), 'wood_honey', bevel=0.01))
    for sx in (-1, 1):
        parts.append(leg(f'leg{sx}', (sx * 0.29, 0.31, 0.95), (sx * 0.45, 0.2, 0.004), 0.03))
    parts.append(leg('legb', (0, 0.345, 0.95), (0, 0.4, 0.004), 0.03))
    parts += soft.desk('d_', 0, -0.3, W=1.0, D=0.55, pad=False)
    parts.append(slab('mat', 0.6, 0.25, 0.006, 0.04, (-0.02, -0.41, 0.616), 'plastic_grey', bevel=0))
    parts += soft.laptop('l_', 0, -0.35, 0.62, screen='wall_laptop_screen', trim='laminate')
    return parts


def rear(W, H, Z):
    """What shows from behind: two metal arms from post to post, and a vented box with its cables hanging down.
    None of it is deeper than the posts: the game fits the item to its tiles by its size."""
    parts = [soft.front(f'rear_arm{k}', W * 0.7, 0.09, 0.03, 0.02, 0, 0.407, Z + dz * H, 'metal_soft', n=1) for k, dz in enumerate((-0.22, 0.22))]
    h = H * 0.36
    parts.append(soft.front('rear_box', W * 0.32, h, 0.04, 0.05, 0, 0.4035, Z, 'plastic_grey', n=3))
    for k in range(3):
        parts.append(soft.front(f'rear_vent{k}', W * 0.23, 0.035, 0.006, 0.01, 0, 0.4242, Z + (1 - k) * h * 0.24, 'plastic_charcoal', n=1))
    for k, x in enumerate((-0.16, -0.08, 0.14)):
        parts.append(soft.front(f'rear_cable{k}', 0.034, Z - h / 2 + 0.02, 0.022, 0.01, x, 0.416, (Z - h / 2) / 2 + 0.01, 'laminate', n=1))
    return parts


def l2():
    parts = soft.monitor_wall('mw_', 0.25) + rear(2.3, 1.2, 1.38)
    for i, x in enumerate((-0.6, 0.0, 0.6)):
        parts.append(slab(f'kbd{i}', 0.36, 0.14, 0.022, 0.03, (x, -0.06, 0.641), 'metal_soft', bevel=0.005))
        parts.append(slab(f'mouse{i}', 0.055, 0.085, 0.026, 0.026, (x + 0.25, -0.06, 0.643), 'metal_soft', bevel=0.007))
    return parts + soft.mug('mug_', -0.88, 0.05, 0.63)


def l3():
    parts = soft.monitor_wall('mw_', 0.25, W=2.6, H=1.5, Z=1.3, tiles=(3, 2), leds=5, depth=0.62) + rear(2.6, 1.5, 1.3)
    for sx in (-1, 1):
        parts += soft.monitor('m%d' % sx, sx * 0.62, -0.08, 0.63, rz=sx * math.radians(-12), W=0.48, H=0.3, screen=f'wall_side{(sx + 1) // 2}_screen')
        parts.append(slab(f'kbd{sx}', 0.32, 0.11, 0.022, 0.025, (sx * 0.6, -0.225, 0.641), 'metal_soft', bevel=0.005, rot=(0, 0, sx * math.radians(-12))))
    parts.append(cyl('beacon_post', 0.02, 0.32, (1.21, 0.32, 2.19), 'metal_dark', verts=8, bevel=0))
    parts.append(cyl('beacon_cup', 0.05, 0.03, (1.21, 0.32, 2.335), 'metal_dark', verts=12, bevel=0))
    return parts


def is_wall(name):
    """The big screen, its back and the posts it stands on: they turn see-through while they hide somebody."""
    return name.startswith(('wall_frame', 'mw_back', 'mw_post', 'mw_seam', 'beacon_', 'rear_'))


WALL_SCREENS = ('wall_screen', 'wall_beacon')

reset(); join(l1(), 'monitoring_wall_l1'); export(tier_path(1), budget=BUDGET[1])
reset(); soft.split_tall(l2(), 'monitoring_wall_l2', is_wall, WALL_SCREENS); export(tier_path(2), budget=BUDGET[2])
reset()
uvsphere('wall_beacon_led', 0.055, (1.21, 0.32, 2.385), 'led_amber', seg=10, rings=6)
soft.split_tall(l3(), 'monitoring_wall_l3', is_wall, WALL_SCREENS)
export(tier_path(3), budget=BUDGET[3])
