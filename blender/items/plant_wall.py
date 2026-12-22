"""Office shop: plant_wall. l1 two pots, l2 ladder shelf of plants, l3 living wall with grow light."""
import os, sys, math, random
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
from sculpt import Field, ellipsoid
from soft import front, leaf, settle, slab, squash

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
BUDGET = {1: 3000, 2: 4000, 3: 6000}


def l1():
    return (settle(squash(soft.tall_plant('a_', 1, sparse=True), 0.9, 0.9, 0.9), -0.3, 0.1, 0)
            + settle(squash(soft.bush('b_', 5), 1.3, 1.3, 1.3), 0.35, 0.05, 0))


def l2():
    parts = []
    for sx in (-1, 1):
        parts.append(box(f'rail{sx}', (0.05, 0.05, 1.6), (sx * 0.62, 0.3, 0.8), 'wood_honey', bevel=0.012, segments=1, rot=(math.radians(-8), 0, 0)))
    pots = iter([soft.blades, soft.rosette, soft.mop, soft.blades])
    for i, z in enumerate((0.3, 0.75, 1.2)):
        y = 0.3 - (1.6 - z) * math.tan(math.radians(8)) * 0.5 + 0.05 * (2 - i)
        parts.append(box(f'shelf{i}', (1.24, 0.3 - i * 0.04, 0.04), (0, y - 0.02, z), 'wood_honey', bevel=0.012, segments=1))
        n = 3 if i < 2 else 2
        for k in range(n):
            x = (k - (n - 1) / 2) * 0.38
            if (i + k) % 2:
                parts += soft.trailing_plant(f't{i}{k}', x, y - 0.04, z + 0.02, s=0.9, seed=i * 3 + k)
            else:
                parts += settle(squash(next(pots)(f'p{i}{k}', i * 3 + k + 1), 0.62, 0.62, 0.62), x, y - 0.02, z + 0.02)
    return parts + settle(squash(soft.tall_plant('f_', 9, sparse=True), 0.75, 0.75, 0.75), 0.95, 0.05, 0)


def l3():
    """Swathes of different greens over the frame, with big leaves and a few blooms breaking the edge."""
    W, H, Z0 = 2.1, 1.85, 0.34
    rnd = random.Random(4)
    parts = [
        front('frame', W + 0.1, H + 0.1, 0.12, 0.08, 0, 0.44, 0.25 + H / 2, 'wood_walnut', bevel=0.02, n=4),
        slab('planter', W + 0.12, 0.36, 0.3, 0.06, (0, 0.24, 0.15), 'wood_honey', bevel=0.02),
        slab('planter_soil', W, 0.26, 0.02, 0.04, (0, 0.24, 0.3), 'soil', bevel=0, n=2),
        box('growbar', (W - 0.2, 0.08, 0.05), (0, 0.3, 0.25 + H + 0.1), 'metal_dark', bevel=0.012, segments=1),
    ]
    band = {'leaf': [], 'leaf_dark': [], 'leaf_light': []}
    for r in range(7):
        for c in range(9):
            x = -W / 2 + 0.13 + c * (W - 0.26) / 8 + (0.05 if r % 2 else -0.03)
            z = Z0 + 0.06 + r * (H - 0.2) / 6.6
            u = x * 0.9 + 0.55 * math.sin(z * 2.6) + z * 0.55
            band[['leaf_dark', 'leaf', 'leaf_light', 'leaf'][int(math.floor(u / 0.42)) % 4]].append((min(max(x, -W / 2 + 0.1), W / 2 - 0.1), z))
    for m, spots in band.items():
        F = Field((-W / 2 - 0.12, 0.12, 0.2), (W / 2 + 0.12, 0.46, Z0 + H + 0.1), 0.014)
        for x, z in spots:
            r = rnd.uniform(0.125, 0.17)
            F.add(ellipsoid((x + rnd.uniform(-0.03, 0.03), 0.365, z + rnd.uniform(-0.03, 0.03)), (r * 1.08, r * 0.95, r)), 0.012)
        parts.append(F.mesh(f'moss_{m}', 500, mat(m), soft=1.6))

    def fern(name, x, y, z, n, L, green):
        for j in range(n):
            a = math.pi * (j + 0.5) / n * 2
            parts.append(leaf(f'{name}{j}', (x, y, z), -math.pi / 2 + 1.25 * math.cos(a), math.radians(34 + 34 * math.sin(a)), L, L * 0.5, math.radians(80), green, stations=3))
    for i, (x, z) in enumerate([(-0.72, 1.72), (0.1, 1.86), (0.76, 1.6), (-0.3, 1.25), (0.42, 1.12), (-0.8, 0.86)]):
        fern(f'fern{i}', x, 0.26, z, 7, 0.27, ['leaf_light', 'leaf_dark', 'leaf_dark', 'leaf_light', 'leaf', 'leaf'][i])
    for i in range(6):
        fern(f'low{i}', -W / 2 + 0.2 + i * (W - 0.4) / 5, 0.21, 0.3, 5, 0.32, ['leaf', 'leaf_light', 'leaf_dark'][i % 3])
    for i in range(7):
        x, z = -W / 2 + 0.2 + rnd.random() * (W - 0.4), Z0 + 0.15 + rnd.random() * (H - 0.35)
        parts.append(uvsphere(f'bloom{i}', 0.036, (x, 0.225, z), ['role_designer', 'rug_mustard'][i % 2], seg=7, rings=5))
    return parts


for lvl, fn in ((1, l1), (2, l2), (3, l3)):
    reset()
    join(fn(), f'plant_wall_l{lvl}')
    if lvl == 3:
        box('plant_wall_grow_glow', (2.0, 0.02, 0.02), (0, 0.27, 2.17), 'grow', bevel=0)
    export(tier_path(lvl), budget=BUDGET[lvl])
