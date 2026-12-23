"""Office shop: trophy_case. l1 a low bench with one trophy, l2 a glass cabinet on turned legs, l3 a wall unit with one big cup under an arch."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
from soft import box, front, slab, trophy

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}
WOOD = 'wood_walnut'


def turned_leg(name, x, y, h):
    return lathe(name, [(0.001, 0), (0.022, 0), (0.026, 0.12 * h), (0.02, 0.3 * h), (0.035, 0.7 * h), (0.035, 0.88 * h), (0.026, h)], (x, y, 0), WOOD, steps=10)


def l1():
    parts = [slab('bench', 1.0, 0.36, 0.055, 0.08, (0, 0.25, 0.4625), WOOD, bevel=0.014, segments=2, n=4),
             slab('lower', 0.86, 0.28, 0.03, 0.05, (0, 0.25, 0.15), WOOD, bevel=0.008)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(turned_leg(f'leg{sx}{sy}', sx * 0.42, 0.25 + sy * 0.12, 0.44))
    parts += trophy('t1', -0.17, 0.25, 0.49, s=0.95, fine=True)
    parts += soft.pile('sb', 0.2, 0.25, 0.165, n=3, seed=3)
    # A framed certificate, leaning back on its stand.
    lean = math.radians(-10)
    for name, w, h, t, r, y, m in (('frame', 0.26, 0.2, 0.025, 0.025, 0.335, 'wood_honey'), ('cert', 0.2, 0.14, 0.006, 0.01, 0.3185, 'paper_sheet'), ('seal', 0.036, 0.036, 0.004, 0.017, 0.312, 'gold')):
        o = front(name, w, h, t, r, 0.27 + (0.06 if name == 'seal' else 0), y, 0.592 - (0.035 if name == 'seal' else 0), m)
        o.rotation_euler.x += lean
        if name == 'seal':
            o.location.y -= 0.006
        parts.append(o)
    return parts


W2, D2, H2, Y2 = 0.95, 0.42, 1.67, 0.25


def l2():
    parts = [slab('base', W2, D2, 0.09, 0.06, (0, Y2, 0.215), WOOD, bevel=0.012, n=4),
             slab('crown', W2 + 0.04, D2 + 0.04, 0.055, 0.08, (0, Y2, H2 + 0.0075), WOOD, bevel=0.014, segments=2, n=4),
             slab('crown_step', W2 - 0.16, D2 - 0.12, 0.045, 0.08, (0, Y2, H2 + 0.055), WOOD, bevel=0.012, n=4),
             front('back', W2 - 0.05, H2 - 0.28, 0.012, 0.02, 0, Y2 + D2 / 2 - 0.038, 0.95, 'case_teal', n=1),
             front('rear', W2 - 0.05, H2 - 0.28, 0.014, 0.02, 0, Y2 + D2 / 2 - 0.025, 0.95, WOOD, n=1)]      # what a turned view sees
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(cyl(f'post{sx}{sy}', 0.02, H2 - 0.27, (sx * (W2 / 2 - 0.035), Y2 + sy * (D2 / 2 - 0.035), 0.95), WOOD, verts=10, bevel=0))
            parts.append(turned_leg(f'leg{sx}{sy}', sx * (W2 / 2 - 0.08), Y2 + sy * (D2 / 2 - 0.08), 0.18))
    for i, (z, kinds) in enumerate(((0.26, ('plaque', 'cup')), (0.75, ('star', 'orb')), (1.21, ('cup', 'plaque')))):
        if i:
            parts.append(slab(f'shelf{i}', W2 - 0.1, D2 - 0.09, 0.018, 0.02, (0, Y2, z - 0.009), 'glass_frame', bevel=0, n=1))
        for k, kind in enumerate(kinds):
            parts += trophy(f't{i}{k}', (k - 0.5) * 0.42, Y2 - 0.02, z, s=1.02, kind=kind, gold='gold_lit')
    return parts


def l2_lights():
    """A strip of light under the lid and under each shelf, behind the front posts."""
    join([box(f'tc_strip{j}', (W2 - 0.14, 0.022, 0.014), (0, Y2 - D2 / 2 + 0.062, z), 'lamp', bevel=0) for j, z in enumerate((0.722, 1.182, H2 - 0.03))], 'trophy_case_lamp_glow')


def l2_glass():
    h = H2 - 0.28
    g = [plane('tc_glass_front', W2 - 0.08, h, (0, Y2 - D2 / 2 + 0.035, 0.95), 'glass_clear')]
    for sx in (-1, 1):
        g.append(plane(f'tc_glass_side{sx}', D2 - 0.08, h, (sx * (W2 / 2 - 0.035), Y2, 0.95), 'glass_clear', rot=(math.pi / 2, 0, math.pi / 2)))
    return g


W3, H3, Y3 = 2.1, 1.95, 0.3
SHELVES = (0.16, 0.74, 1.32)


def l3():
    parts = [slab('plinth', W3, 0.4, 0.16, 0.06, (0, Y3, 0.08), WOOD, bevel=0.014),
             front('back', W3 - 0.08, H3 - 0.21, 0.014, 0.02, 0, 0.472, H3 / 2 + 0.03, 'case_teal', n=1),
             front('rear', W3 - 0.08, H3 - 0.21, 0.015, 0.02, 0, 0.4865, H3 / 2 + 0.03, WOOD, n=1),
             slab('crown', W3, 0.4, 0.07, 0.07, (0, Y3, H3 - 0.035), WOOD, bevel=0.016, segments=2, n=4)]
    for x in (-1.01, -0.36, 0.36, 1.01):
        parts.append(box(f'upright{x}', (0.06, 0.36, H3 - 0.2), (x, Y3 + 0.01, H3 / 2 + 0.03), WOOD, bevel=0.012, segments=1))
    kinds = ('cup', 'star', 'plaque', 'orb')
    for sx in (-1, 1):
        for j, z in enumerate(SHELVES):
            if j:
                parts.append(box(f'shelf{sx}{j}', (0.6, 0.34, 0.035), (sx * 0.685, Y3 + 0.015, z - 0.0175), WOOD, bevel=0))
            for k in (-1, 1):
                parts += trophy(f't{sx}{j}{k}', sx * 0.685 + k * 0.145, Y3 - 0.02, z, s=0.92, kind=kinds[(j + (k > 0) + (sx > 0) * 2) % 4])
    # The middle bay: an arch over one big cup on a round stepped stand.
    r, top, z0 = 0.33, H3 - 0.07, 1.48
    arch = [(r * math.cos(math.radians(a)), z0 + r * math.sin(math.radians(a))) for a in range(0, 181, 20)]
    half = len(arch) // 2
    parts.append(soft.outline('arch_r', arch[:half + 1] + [(arch[half][0], top), (r, top)], 0.3, (0, Y3, 0), WOOD))
    parts.append(soft.outline('arch_l', arch[half:] + [(-r, top), (arch[half][0], top)], 0.3, (0, Y3, 0), WOOD))
    for k, (rad, z, m) in enumerate(((0.165, 0.2, 'wood_honey'), (0.14, 0.28, WOOD), (0.115, 0.36, 'wood_honey'))):
        o = cyl(f'stand{k}', rad * 1.75, 0.08, (0, Y3 - 0.01, z), m, verts=20, bevel=0.01, segments=1)
        o.scale.y = 0.62
        parts.append(o)
    big = trophy('big', 0, 0, 0.4, s=1.9, fine=True)
    return parts + place(soft.squash(big, 1, 0.74, 1), 0, Y3 - 0.015)      # shallower than it is wide, to stand clear of the back


def l3_lights():
    strips = [box(f'tc_strip{sx}{j}', (0.54, 0.02, 0.014), (sx * 0.685, 0.15, z - 0.045), 'lamp', bevel=0) for sx in (-1, 1) for j, z in enumerate((0.74, 1.32, H3 - 0.07))]
    join(strips, 'trophy_case_lamp_glow')


reset(); join(l1(), 'trophy_case_l1'); export(tier_path(1), budget=BUDGET[1])
reset(); join(l2(), 'trophy_case_l2'); l2_lights(); l2_glass(); export(tier_path(2), budget=BUDGET[2])
reset(); join(l3(), 'trophy_case_l3'); l3_lights(); export(tier_path(3), budget=BUDGET[3])
