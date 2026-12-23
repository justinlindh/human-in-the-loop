'''Wall window: a deep frame round two sashes, the lower one standing in front as if it slides up, with
bronze lifts. window_glass (pal_window) is separate for day/night.
Origin at the bottom center of the frame; faces -Y; the frame stands 1 cm proud of a 0.2 m wall on
each side. The sill is built by the game (office.js), so it can go where tall furniture stands.'''
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *

reset()
W, H, D, F = 1.6, 1.3, 0.22, 0.08
MEET = 0.72                      # height of the rail where the sashes meet
S, T = 0.055, 0.045              # a sash bar's width and depth
WHITE = 'plastic_white'


def bar(name, w, d, h, x, y, z, bevel=0.008):
    return box(name, (w, d, h), (x, y, z), WHITE, bevel=bevel, segments=1)


parts = [
    bar('top', W, D, F, 0, 0, H - F / 2, 0.014),
    bar('bottom', W, D, F, 0, 0, F / 2, 0.014),
    bar('left', F, D, H, -W / 2 + F / 2, 0, H / 2, 0.014),
    bar('right', F, D, H, W / 2 - F / 2, 0, H / 2, 0.014),
]
inner = W / 2 - F
for name, z0, z1, y in (('low', F, MEET + S / 2, -0.032), ('high', MEET - S / 2, H - F, 0.022)):
    for sx in (-1, 1):
        parts.append(bar(f'{name}_side{sx}', S, T, z1 - z0, sx * (inner - S / 2), y, (z0 + z1) / 2))
    parts.append(bar(f'{name}_rail', 2 * inner, T + 0.004, S, 0, y, z1 - S / 2))
parts.append(bar('low_foot', 2 * inner, T + 0.004, S * 1.3, 0, -0.032, F + S * 0.65))
parts.append(bar('low_mullion', 0.036, T - 0.006, MEET - F, 0, -0.032, (F + MEET) / 2))
# The wall's own cap colour: a wall draws once per material, and there is no room for one more.
METAL = 'slab_edge'
for sx in (-1, 1):
    parts.append(box(f'lift{sx}', (0.12, 0.022, 0.026), (sx * 0.36, -0.066, F + S * 0.75), METAL, bevel=0))
parts.append(box('catch', (0.08, 0.02, 0.028), (0, -0.065, MEET), METAL, bevel=0))
join(parts, 'window_frame')
plane('window_glass', 2 * inner + 0.01, H - 2 * F + 0.01, (0, 0.012, H / 2), 'window')
export()
