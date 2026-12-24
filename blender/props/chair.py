'''Office chair: a thick seat that rolls down in front, a back that wraps the sitter in a grey shell,
bent arm posts and a cast five-star base. The game seats people by its seat top (0.43) and back.
An --out ending in _low.glb writes the lighter chair Low quality loads.'''
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import numpy as np
from sculpt import Field, V, ellipsoid, rbox, rot, tube
from soft import pipe, slab

reset()
LOW = out_path().endswith('_low.glb')
pick = lambda full, low: low if LOW else full   # triangles and sides, taken mostly from the base and underside
F = Field((-0.33, -0.33, -0.01), (0.33, 0.33, 0.16), 0.0045)
parts = []
for i in range(5):
    a = math.radians(90 + i * 72)
    c, s = math.cos(a), math.sin(a)
    F.add(tube([(0, 0, 0.1), (c * 0.13, s * 0.13, 0.086), (c * 0.262, s * 0.262, 0.064)], [0.034, 0.026, 0.019], 0.01), 0.02)
    parts.append(cyl(f'caster{i}', 0.034, 0.034, (c * 0.262, s * 0.262, 0.034), 'plastic_charcoal', verts=pick(9, 6), bevel=0, rot=(math.pi / 2, 0, a + 0.5)))
F.add(ellipsoid((0, 0, 0.1), (0.05, 0.05, 0.04)), 0.02)
parts.append(F.mesh('star', pick(360, 130), mat('plastic_charcoal')))
parts.append(cyl('lift', 0.024, 0.2, (0, 0, 0.22), 'plastic_grey', verts=pick(10, 6), bevel=0))
parts.append(slab('pan', 0.36, 0.34, 0.035, 0.08, (0, 0.0, 0.33), 'plastic_charcoal', bevel=0, n=pick(3, 1)))


def seat(p):
    q = p - V(0, -0.01, 0.383)
    lip = np.clip(-q[..., 1] - 0.1, 0, 1)             # the front edge drops away behind the knees
    dish = 0.35 * np.clip(0.03 - q[..., 0] ** 2 - 0.6 * q[..., 1] ** 2, 0, 1)
    q = np.stack([q[..., 0], q[..., 1], q[..., 2] + lip ** 2 * 1.4 + dish], axis=-1)
    return ellipsoid((0, 0, 0), (0.242, 0.232, 0.048), None, 3.2)(q)


S = Field((-0.3, -0.3, 0.28), (0.3, 0.28, 0.47), 0.005)
S.add(seat)
parts.append(S.mesh('seat', pick(320, 170),mat('fabric_slate'), soft=1.6))

# The back: a curved sheet cut to a rounded outline, wider at the hips; a shell with the cushion in it.
TILT, BACK = rot(-9, 0, 0), V(0, 0.262, 0.715)


def sheet(thick, y):
    def f(p):
        q = (p - BACK) @ TILT
        return rbox((0, 0, 0), (0.4, thick, 0.4), 0.006)(np.stack([q[..., 0], q[..., 1] - y + 1.15 * q[..., 0] ** 2 - 0.35 * np.clip(q[..., 2] + 0.05, -1, 0) ** 2, q[..., 2]], axis=-1))
    return f


def outline(half_x, half_z, n=3.2):
    def f(p):
        q = (p - BACK) @ TILT
        w = 1 - 0.1 * np.clip(q[..., 2] / 0.21, -1, 1)
        return (((np.abs(q[..., 0]) / (half_x * w)) ** n + (np.abs(q[..., 2]) / half_z) ** n) ** (1 / n) - 1) * min(half_x, half_z)
    return f


for name, thick, y, half, k, tris, m in (('shell', 0.013, 0.022, (0.232, 0.212), 0.014, pick(400, 260), 'plastic_grey'), ('cushion', 0.024, -0.008, (0.212, 0.192), 0.034, pick(340, 170), 'fabric_slate')):
    B = Field((-0.3, 0.08, 0.42), (0.3, 0.42, 1.0), 0.0052)
    B.add(sheet(thick, y)).keep(outline(*half), k)
    parts.append(B.mesh(name, tris, mat(m), soft=1.55))
parts.append(pipe('spine', [(0, 0.1, 0.335), (0, 0.235, 0.355), (0, 0.292, 0.46), (0, 0.297, 0.64)], [0.024, 0.026, 0.024, 0.017], 'plastic_charcoal', pick(110, 56)))
for sx in (-1, 1):
    parts.append(pipe(f'post{sx}', [(sx * 0.16, 0.05, 0.338), (sx * 0.246, 0.05, 0.36), (sx * 0.256, 0.04, 0.45), (sx * 0.245, 0.03, 0.55)], [0.017, 0.018, 0.016, 0.014], 'plastic_charcoal', pick(76, 44)))
    parts.append(slab(f'pad{sx}', 0.062, 0.22, 0.028, 0.028, (sx * 0.24, 0.0, 0.562), 'plastic_charcoal', bevel=pick(0.01, 0), n=pick(3, 1)))
join(parts, 'chair')
export()
