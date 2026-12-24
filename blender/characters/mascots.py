"""The Waffle Party's dancers: a waffle, a syrup bottle and a pat of butter, each with short legs and
mitten hands. The game moves the parts with plain transforms (src/render/mascots.js), so every part is
modelled round its own pivot at the origin. Front faces -Y, 1 unit = 1 metre.

For each of waffle, syrup and butter:
  <who>_body   pivot between the hips, the body standing on it, with the mouth and cheeks
  <who>_eyes   pivot on the line between the eyes, so a blink squashes them where they are
  <who>_hat    pivot where it sits on the body: cream and a berry, the cap, a butter curl
  <who>_arm    pivot at the shoulder, hanging down to the elbow
  <who>_hand   pivot at the elbow, hanging down: the forearm and its mitten, thumb toward the front
  <who>_leg    pivot at the hip, down to the knee
  <who>_foot   pivot at the knee: the shin and its shoe
"""
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import reset, box, uvsphere, mat, join, export, require_parts, out_path
import sculpt
from sculpt import Field, ellipsoid, rbox, tube, torus, rot

reset()
if '--detail' not in sys.argv and out_path().endswith('_low.glb'):      # the lighter kit Low quality loads
    sculpt.DETAIL = 0.55

ARM, FOREARM, THIGH, SHIN = 0.15, 0.13, 0.13, 0.11     # joint to joint, as in mascots.js


def solid(name, lo, hi, tris, material, *ops, voxel=0.008):
    """One sculpted part: ops are ('add' | 'cut', shape, blend)."""
    f = Field(lo, hi, voxel)
    for how, shape, k in ops:
        getattr(f, how)(shape, k)
    return f.mesh(name, tris, mat(material))


def limbs(who, sleeve, shoe, r=0.04):
    solid(f'{who}_arm', (-0.1, -0.1, -0.24), (0.1, 0.1, 0.1), 90, sleeve,
          ('add', tube([(0, 0, 0), (0, 0, -ARM)], [r * 1.05, r * 0.95]), 0))
    glove = solid('glove', (-0.14, -0.16, -0.32), (0.14, 0.14, 0.02), 260, 'pot_cream',
                  ('add', ellipsoid((0, 0, -FOREARM - 0.055), (0.062, 0.05, 0.075)), 0),
                  ('add', ellipsoid((0, -0.055, -FOREARM - 0.03), (0.026, 0.045, 0.028), rot(-35)), 0.02),
                  ('add', torus((0, 0, -FOREARM + 0.012), 0.042, 0.02), 0.006))
    fore = solid('fore', (-0.1, -0.1, -0.2), (0.1, 0.1, 0.08), 80, sleeve,
                 ('add', tube([(0, 0, 0), (0, 0, -FOREARM)], [r * 0.95, r * 0.85]), 0))
    join([glove, fore], f'{who}_hand')
    solid(f'{who}_leg', (-0.1, -0.1, -0.22), (0.1, 0.1, 0.1), 90, sleeve,
          ('add', tube([(0, 0, 0.01), (0, 0, -THIGH)], [r * 1.15, r]), 0))
    boot = solid('boot', (-0.14, -0.24, -0.26), (0.14, 0.16, 0.0), 240, shoe,
                 ('add', ellipsoid((0, -0.045, -SHIN - 0.025), (0.068, 0.115, 0.055)), 0),
                 ('add', ellipsoid((0, 0.01, -SHIN + 0.01), (0.055, 0.058, 0.05)), 0.03),
                 ('cut', rbox((0, 0, -SHIN - 0.12), (0.3, 0.3, 0.06), 0.001), 0.012))
    shin = solid('shin', (-0.1, -0.1, -0.18), (0.1, 0.1, 0.08), 70, sleeve,
                 ('add', tube([(0, 0, 0), (0, 0, -SHIN)], [r, r * 0.95]), 0))
    join([boot, shin], f'{who}_foot')


def eyes(who, gap, w, h):
    """Two big round eyes looking a little inward, with a catch of light each."""
    parts = []
    for s in (-1, 1):
        x = s * gap
        parts += [uvsphere(f'white{s}', 1.0, (x, 0, 0), 'paper', seg=14, rings=8, scale=(w, 0.028, h)),
                  uvsphere(f'pupil{s}', 1.0, (x - s * w * 0.14, -0.02, -h * 0.04), 'eye', seg=14, rings=7, scale=(w * 0.62, 0.016, h * 0.66)),
                  uvsphere(f'shine{s}', 1.0, (x - s * w * 0.14 + w * 0.2, -0.036, h * 0.26), 'paper', seg=8, rings=5, scale=(w * 0.2, 0.006, h * 0.17))]
    join(parts, f'{who}_eyes')


def smile(z, y, w=0.075, cheeks=0.19, cheek_y=None):
    """A wide open smile, its corners well up so that it still smiles from above, with a tongue, and cheeks."""
    mouth = solid('mouth', (-0.16, y - 0.05, z - 0.14), (0.16, y + 0.05, z + 0.08), 170, 'eye',
                  ('add', ellipsoid((0, y, z), (w * 1.3, 0.02, w * 1.25)), 0),
                  ('cut', ellipsoid((0, y, z + w * 0.85), (w * 1.5, 0.2, w * 1.15)), 0.006), voxel=0.005)
    tongue = uvsphere('tongue', 1.0, (0, y - 0.012, z - w * 0.86), 'fabric_rose', seg=12, rings=6, scale=(w * 0.55, 0.012, w * 0.24))
    cy = y if cheek_y is None else cheek_y
    blush = [uvsphere(f'cheek{s}', 1.0, (s * cheeks, cy, z + 0.015), 'blush', seg=12, rings=6, scale=(0.042, 0.012, 0.028)) for s in (-1, 1)]
    return [mouth, tongue, *blush]


# The waffle: a crisp golden grid over a darker middle, the face on the grid.
W, T = 0.41, 0.105
crust = [('add', rbox((0, 0, 0.42), (W, T, 0.4), 0.075), 0)]
STEP = 0.155
for i in range(-2, 3):
    for k in range(-2, 3):
        # The two rows of the middle columns that carry the face stay whole at the front.
        for side in (-1, 1):
            if side < 0 and abs(i) <= 1 and k in (0, 1):
                continue
            crust.append(('cut', rbox((i * STEP, side * T, 0.42 + k * STEP), (0.056, 0.052, 0.056), 0.02), 0.012))
body = solid('crust', (-0.5, -0.2, -0.05), (0.5, 0.2, 0.9), 2600, 'wood_honey', *crust, voxel=0.0075)
middle = box('middle', (0.72, 0.13, 0.7), (0, 0, 0.42), 'out_clay', bevel=0.02, segments=1)
join([body, middle, *smile(0.415, -T - 0.002, cheeks=0.17)], 'waffle_body')
eyes('waffle', 0.098, 0.08, 0.098)
cream = solid('cream', (-0.3, -0.2, -0.08), (0.3, 0.2, 0.3), 420, 'pot_cream',
              ('add', ellipsoid((0, 0, 0.03), (0.17, 0.12, 0.06)), 0),
              ('add', ellipsoid((0.015, 0, 0.09), (0.115, 0.095, 0.05)), 0.02),
              ('add', ellipsoid((0.0, 0, 0.14), (0.06, 0.055, 0.045)), 0.02),
              ('add', ellipsoid((-0.13, -0.05, -0.02), (0.05, 0.05, 0.07)), 0.03))
berry = solid('berry', (-0.1, -0.1, 0.1), (0.12, 0.1, 0.32), 200, 'out_red',
              ('add', ellipsoid((0.01, 0, 0.2), (0.05, 0.05, 0.058)), 0))
stalk = [box(f'stalk{i}', (0.055, 0.018, 0.012), (0.01 + 0.022 * math.cos(i * 2.1), 0.022 * math.sin(i * 2.1), 0.255), 'leaf', bevel=0.004, segments=1, rot=(0, 0.35, i * 2.1)) for i in range(3)]
join([cream, berry, *stalk], 'waffle_hat')
limbs('waffle', 'fabric_teal', 'fabric_terracotta')

# The syrup bottle: round shoulders into a thin neck, a loop to hold, a paper label with one drop on it.
jug = solid('jug', (-0.4, -0.3, -0.05), (0.42, 0.3, 1.0), 1500, 'wood_walnut',
            ('add', rbox((0, 0, 0.32), (0.27, 0.185, 0.32), 0.13), 0),
            ('add', ellipsoid((0, 0, 0.58), (0.23, 0.165, 0.18)), 0.06),
            ('add', tube([(0, 0, 0.66), (0, 0, 0.86)], [0.105, 0.08]), 0.07),
            ('add', torus((0.135, 0, 0.74), 0.075, 0.024, rot(90)), 0.02))
label = solid('label', (-0.32, -0.24, 0.02), (0.32, 0.24, 0.34), 420, 'pot_cream',
              ('add', rbox((0, 0, 0.32), (0.278, 0.193, 0.32), 0.13), 0),
              ('cut', rbox((0, 0, 0.62), (0.6, 0.6, 0.34), 0.001), 0.01),
              ('cut', rbox((0, 0, -0.27), (0.6, 0.6, 0.34), 0.001), 0.01))
drop = solid('drop', (-0.1, -0.26, 0.06), (0.1, -0.14, 0.28), 140, 'marker_orange',
             ('add', ellipsoid((0, -0.196, 0.145), (0.043, 0.014, 0.043)), 0),
             ('add', tube([(0, -0.196, 0.16), (0, -0.196, 0.222)], [0.03, 0.004]), 0.014), voxel=0.005)
join([jug, label, drop, *smile(0.42, -0.186, w=0.066, cheeks=0.15, cheek_y=-0.182)], 'syrup_body')
eyes('syrup', 0.09, 0.074, 0.092)
cap = solid('cap', (-0.16, -0.16, -0.06), (0.16, 0.16, 0.24), 420, 'fabric_mustard',
            ('add', tube([(0, 0, 0.01), (0, 0, 0.075)], [0.098, 0.092]), 0),
            ('cut', rbox((0, 0, -0.12), (0.3, 0.3, 0.11), 0.001), 0.01),
            ('add', tube([(0, 0, 0.13), (0, 0, 0.185)], [0.045, 0.03]), 0.03))
join([cap], 'syrup_hat')
limbs('syrup', 'fabric_terracotta', 'fabric_mustard')

# The butter: a wide, soft pat slumping on one side, melting over a tutu of pleated butter paper.
melt = [('add', rbox((0, 0, 0.27), (0.335, 0.19, 0.2), 0.1, rot(0, 4, 0)), 0),
        ('add', ellipsoid((0.02, 0, 0.12), (0.36, 0.215, 0.1)), 0.06)]
for x, y, z in ((-0.29, -0.06, 0.05), (-0.17, -0.17, 0.035), (0.0, -0.19, 0.06), (0.16, -0.175, 0.03), (0.3, -0.05, 0.055), (0.2, 0.15, 0.04), (-0.05, 0.18, 0.05), (-0.24, 0.13, 0.035)):
    melt.append(('add', ellipsoid((x, y, z), (0.045, 0.036, 0.062)), 0.035))
pat = solid('pat', (-0.44, -0.3, -0.06), (0.44, 0.3, 0.54), 1300, 'butter', *melt)


def pleats(p):
    """A ring of paper round the hips, folded up and down as it goes round."""
    x, y, z = p[..., 0], p[..., 1] * 1.3, p[..., 2]
    r, a = np.sqrt(x * x + y * y), np.arctan2(y, x)
    fold = 0.03 * np.cos(a * 15) * np.clip((r - 0.2) / 0.25, 0, 1)
    d = np.abs(z - 0.0 + 0.16 * np.clip(r - 0.2, 0, 1) - fold) * 0.62 - 0.009
    return np.maximum(d, np.maximum(r - 0.475 - 0.012 * np.cos(a * 15), 0.16 - r))


tutu = Field((-0.54, -0.44, -0.12), (0.54, 0.44, 0.1), 0.0065).add(pleats).mesh('tutu', 1700, mat('out_blue_pale'))
join([pat, tutu, *smile(0.225, -0.198, w=0.066, cheeks=0.185, cheek_y=-0.192)], 'butter_body')
eyes('butter', 0.1, 0.078, 0.092)
turns = [(0.085 * (1 - i / 20) * math.cos(i * 0.6), 0, 0.085 + 0.085 * (1 - i / 20) * math.sin(i * 0.6)) for i in range(15)]
curl = solid('curl', (-0.16, -0.12, -0.04), (0.16, 0.12, 0.22), 460, 'butter',
             ('add', tube([(-0.02, 0, -0.01), (0.05, 0, 0.012), *turns], [0.03, 0.027, *[0.026 - i * 0.0008 for i in range(15)]]), 0), voxel=0.006)
join([curl], 'butter_hat')
limbs('butter', 'fabric_plum', 'fabric_rose')

require_parts([f'{w}_{p}' for w in ('waffle', 'syrup', 'butter') for p in ('body', 'eyes', 'hat', 'arm', 'hand', 'leg', 'foot')])
export(budget=18000, zfight_kit=True)
