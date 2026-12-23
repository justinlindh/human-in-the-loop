"""The prop that stands for the operations centre in render_icons.py. Built in the current scene, Z up,
front facing -Y, with shapes exaggerated so they read at 20 to 30 px."""
import math
from common import box, cyl


def noc():
    """A dashboard monitor with a heartbeat pulse, a pager at its foot and an alert lamp on top."""
    box('foot', (0.7, 0.4, 0.06), (0, 0.05, 0.03), 'metal_dark', bevel=0.02)
    box('neck', (0.12, 0.08, 0.3), (0, 0.1, 0.2), 'metal_dark', bevel=0.02)
    box('bezel', (1.3, 0.12, 0.85), (0, 0, 0.75), 'plastic_charcoal', bevel=0.05, segments=3)
    box('glass', (1.14, 0.02, 0.69), (0, -0.06, 0.75), 'screen_bg', bevel=0)
    pts = [(-0.52, 0.72), (-0.22, 0.72), (-0.13, 0.62), (-0.03, 1.0), (0.07, 0.5), (0.16, 0.8), (0.24, 0.72), (0.52, 0.72)]
    for i, ((x0, z0), (x1, z1)) in enumerate(zip(pts, pts[1:])):
        L = math.hypot(x1 - x0, z1 - z0)
        box(f'pulse{i}', (L + 0.04, 0.03, 0.055), ((x0 + x1) / 2, -0.075, (z0 + z1) / 2), 'screen_green', bevel=0.01,
            rot=(0, -math.atan2(z1 - z0, x1 - x0), 0))
    cyl('lamp', 0.1, 0.12, (0.45, 0.02, 1.24), 'led_red', verts=16, bevel=0.03)
    box('pager', (0.34, 0.1, 0.22), (-0.45, -0.28, 0.11), 'plastic_charcoal', bevel=0.04)
    box('pagerscr', (0.24, 0.02, 0.09), (-0.45, -0.335, 0.14), 'screen_green', bevel=0.01)


BUILDERS = {'item.noc': noc}
