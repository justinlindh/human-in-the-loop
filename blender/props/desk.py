'''Work desk: a honey top with a grey desk mat, a drawer unit under the sitter's right, tapered legs on the
left and a panel behind. The game squeezes it to 0.74 of its width, so round shapes are drawn wide.'''
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
from soft import front, slab

H, WIDE = 0.62, 1.35       # things stand at H, so the wood stops a hair below it and the mat fills most of the gap
reset()
px, pw = 0.47, 0.28
parts = [
    slab('top', 1.3, 0.7, 0.05, 0.05, (0, 0, H - 0.029), 'wood_honey', bevel=0.016, segments=2, n=4),
    slab('ped', pw, 0.56, 0.5, 0.03, (px, 0.05, 0.32), 'laminate', bevel=0.012),
    slab('pedfoot', pw - 0.05, 0.48, 0.07, 0.02, (px, 0.06, 0.035), 'wood_dark', bevel=0, n=2),
    slab('legrail', 0.05, 0.5, 0.045, 0.01, (-0.55, 0, H - 0.075), 'wood_dark', bevel=0, n=1),
    # Nearly flush with the top's back edge: set further in, the overhang's shadow speckles it.
    front('panel', 0.96, 0.32, 0.024, 0.03, -0.1, 0.324, 0.41, 'laminate'),
    slab('mat', 0.86, 0.3, 0.006, 0.04, (-0.02, -0.17, H - 0.004), 'plastic_grey', bevel=0),
]
for z, h in ((0.45, 0.2), (0.205, 0.24)):
    parts.append(front(f'drawer{z}', pw - 0.05, h - 0.03, 0.022, 0.018, px, -0.236, z, 'laminate', bevel=0.006))
    parts.append(front(f'pull{z}', 0.12, 0.024, 0.026, 0.01, px, -0.256, z + h / 2 - 0.05, 'wood_dark', bevel=0.004))
for sy in (-1, 1):
    leg = cyl(f'leg{sy}', 0.021, H - 0.045, (-0.55, sy * 0.255, (H - 0.045) / 2), 'wood_dark', verts=10, bevel=0, r2=0.034, rot=(math.radians(-5 * sy), math.radians(4), 0))
    leg.scale = (WIDE, 1, 1)
    parts.append(leg)
join(parts, 'desk')
export()
