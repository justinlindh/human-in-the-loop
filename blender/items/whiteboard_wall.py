"""Office shop: whiteboard_wall. l1 small rolling board, l2 wide wall board with sticky notes, l3 wall-sized board with a kanban grid."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
from soft import front, note, slab

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}


def l1():
    return soft.rolling_board('w_', 0, 0.15, W=1.0, H=0.7, Z=0.95, seed=3)


def l2():
    W, H, Z, y = 2.0, 1.0, 1.25, 0.455
    parts = soft.framed_board('b_', W, H, Z, y)
    parts += soft.board_face('f_', W, H, Z, y - 0.023, seed=5, bars=6, notes=6)
    # A block of notes between the chart and the cluster on the right, two rows of three.
    for i in range(6):
        parts.append(note(f'sn{i}', 0.115, 0.16 + (i % 3) * 0.15, y - 0.0242, Z - 0.02 - (i // 3) * 0.15, i + 1, 0.04 * (-1) ** i))
    return parts


def l3():
    W, H, Z, fy = 2.6, 1.75, 1.025, 0.437
    parts = [
        front('frame', W + 0.1, H + 0.1, 0.05, 0.07, 0, 0.474, Z, 'wood_honey', bevel=0.014, n=4),
        front('panel', W, H, 0.05, 0.04, 0, 0.463, Z, 'whiteboard'),
        slab('ledge', W * 0.62, 0.1, 0.03, 0.03, (0, 0.4, 0.2), 'wood_honey', bevel=0.008),
    ]
    parts += soft.board_face('l_', W * 0.55, H * 0.8, Z + 0.05, fy, x=-W * 0.2, seed=9, bars=5, notes=4)
    # Kanban grid on the right: three columns of sticky notes under headers
    for c in range(3):
        cx = 0.45 + c * 0.3
        parts.append(box(f'kh{c}', (0.24, 0.004, 0.02), (cx, fy - 0.002, 1.7), 'marker_blue', bevel=0))
        if c < 2:
            parts.append(box(f'kl{c}', (0.012, 0.004, 1.2), (cx + 0.15, fy - 0.002, 1.05), 'marker_blue', bevel=0))
        for r in range(5 - c):
            parts.append(note(f'kn{c}{r}', 0.125, cx, fy - 0.003, 1.55 - r * 0.16, c + r, 0.03 * (-1) ** (c + r)))
    for i, col in enumerate(['marker_blue', 'marker_green', 'marker_orange']):
        parts.append(cyl(f'mk{i}', 0.014, 0.13, (-0.4 + i * 0.16, 0.39, 0.229), col, verts=8, bevel=0, rot=(0, math.pi / 2, 0)))
    return parts


def legs(x, y, back, top, depth):
    """What the board stands on when there is no wall behind it, in the frame's own wood: a post under each
    end on a long foot, both level with the board's back so it can still hang flat."""
    parts = []
    for sx in (-1, 1):
        parts.append(front(f'post{sx}', 0.07, top, 0.026, 0.01, sx * x, y, top / 2, 'wood_honey', bevel=0.006))
        parts.append(slab(f'foot{sx}', 0.09, depth, 0.05, 0.03, (sx * x, back - depth / 2, 0.025), 'wood_honey', bevel=0.01))
    if top > 0.5:
        parts.append(front('brace', 2 * x, 0.05, 0.02, 0.008, 0, y, 0.3, 'wood_honey', bevel=0.006))
    return parts


LEGS = {2: dict(x=0.8, y=0.455, back=0.472, top=0.74, depth=0.42), 3: dict(x=1.05, y=0.474, back=0.498, top=0.14, depth=0.5)}

for lvl, fn in ((1, l1), (2, l2), (3, l3)):
    reset()
    join(fn(), f'whiteboard_wall_l{lvl}')
    if lvl in LEGS:
        join(legs(**LEGS[lvl]), f'whiteboard_wall_l{lvl}_legs')
    export(tier_path(lvl), budget=BUDGET[lvl])
