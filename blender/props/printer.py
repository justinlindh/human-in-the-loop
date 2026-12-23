"""The office printer, in the parts it comes apart into (src/render/printer.js names what each hangs on).
Every object is one part, with its own place on the whole printer, so nothing here is joined up."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
from soft import slab, crisp, outline

W, D, H = 0.6, 0.5, 0.36          # the case, without its lid
CREAM, FRAME = 'pot_cream', 'metal_dark'
INSIDE, UNDER = 'plastic_white', 'plastic_grey'   # linings: unlike any floor, or a part lying on one reads as an empty frame
BONES = 'fabric_slate'            # what the parts sit in: down there anything darker goes black, and the toner with it
FLAT = math.pi / 2


def plain(name, size, loc, material, rot=(0, 0, 0)):
    """A box with hard edges: twelve triangles, for what is seen small or only from one side."""
    return crisp(box(name, size, loc, material, bevel=0, rot=rot))


def gear(name, r, t, loc, teeth, material='fabric_mustard'):
    """A fat gear lying flat, its teeth square and its hub raised."""
    pts = []
    for i in range(teeth):
        a = 2 * math.pi * i / teeth
        for da, k in ((-0.3, 0.76), (-0.2, 1), (0.2, 1), (0.3, 0.76)):
            b = a + da * 2 * math.pi / teeth
            pts.append((r * k * math.cos(b), r * k * math.sin(b)))
    o = outline(name, pts, t, (0, 0, 0), material)
    o.rotation_euler = (FLAT, 0, 0)
    o.location = loc
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    hub = cyl(f'{name}_hub', r * 0.34, t + 0.03, loc, FRAME, verts=10, bevel=0)
    return [crisp(o), crisp(hub)]


def shell():
    """What stays standing: the pan on its feet, a post at each corner, and the front and back walls."""
    p = [slab('pan', W - 0.02, D - 0.02, 0.03, 0.04, (0, 0, 0.045), BONES, bevel=0, n=2)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(plain(f'foot{sx}{sy}', (0.07, 0.07, 0.03), (sx * 0.23, sy * 0.18, 0.015), 'plastic_charcoal'))
            p.append(plain(f'post{sx}{sy}', (0.035, 0.035, 0.27), (sx * 0.255, sy * 0.19, 0.195), BONES))
        # The rail along the top of each open side, so the frame still reads as a box with the side gone.
        p.append(plain(f'rail{sx}', (0.028, 0.36, 0.028), (sx * 0.255, 0, 0.318), BONES))
    for sy, name in ((-1, 'front'), (1, 'back')):
        p.append(box(f'{name}wall', (W - 0.01, 0.03, H - 0.055), (0, sy * (D / 2 - 0.015), 0.2025), CREAM, bevel=0.012, segments=2))
        p.append(plain(f'{name}liner', (W - 0.09, 0.008, H - 0.09), (0, sy * (D / 2 - 0.0355), 0.2), INSIDE))
    p.append(plain('slot', (0.3, 0.012, 0.034), (-0.12, -D / 2 - 0.002, 0.305), FRAME))
    p.append(plain('recess', (0.4, 0.008, 0.085), (0, -D / 2 - 0.001, 0.105), FRAME))
    return p


def lid():
    p = [slab('top', W + 0.04, 0.375, 0.04, 0.045, (0, 0.0725, 0.38), 'metal_soft', bevel=0.012, segments=2, n=3)]
    p.append(plain('under', (W - 0.08, 0.3, 0.008), (0, 0.06, 0.3575), UNDER))
    p.append(slab('grip', 0.2, 0.03, 0.022, 0.01, (0, -0.075, 0.408), FRAME, bevel=0, n=1))
    return p


def panel():
    """The strip in front of the lid that the little screen lies on."""
    return [slab('strip', W + 0.04, 0.145, 0.04, 0.045, (0, -0.1925, 0.38), 'metal_soft', bevel=0.012, segments=2, n=3),
            plain('bezel', (0.36, 0.085, 0.022), (0.08, -0.192, 0.404), FRAME, rot=(0.42, 0, 0))]


def side(sx):
    x = sx * (W / 2 + 0.0025)     # no wider than the lid: people walk close by
    p = [box(f'cheek{sx}', (0.03, D - 0.04, H - 0.055), (x, 0, 0.2025), CREAM, bevel=0.012, segments=2)]
    p.append(plain(f'lining{sx}', (0.008, D - 0.1, H - 0.1), (x - sx * 0.0185, 0, 0.2025), INSIDE))
    for i in range(3):
        p.append(plain(f'vent{sx}{i}', (0.008, 0.22, 0.022), (x + sx * 0.0135, 0.03, 0.15 + i * 0.05), FRAME))
    return p


def toner():
    p = [cyl('drum', 0.056, 0.36, (-0.035, -0.005, 0.255), 'plastic_charcoal', verts=12, bevel=0, rot=(0, FLAT, 0))]
    p.append(cyl('cap', 0.064, 0.08, (0.185, -0.005, 0.255), 'out_coral', verts=12, bevel=0.012, segments=1, rot=(0, FLAT, 0)))
    return [crisp(p[0]), p[1]]


def roller():
    p = [crisp(cyl('rubber', 0.045, 0.38, (0, -0.125, 0.285), 'fabric_teal', verts=12, bevel=0, rot=(0, FLAT, 0)))]
    p.append(crisp(cyl('axle', 0.02, 0.47, (0, -0.125, 0.285), 'metal_soft', verts=8, bevel=0, rot=(0, FLAT, 0))))
    return p


def board():
    """Tipped forward, so its face and its chips show from above."""
    p = [plain('card', (0.23, 0.012, 0.17), (0, 0, 0), 'marker_green')]
    for i, (x, z, w, h) in enumerate(((-0.055, 0.025, 0.075, 0.075), (0.055, 0.04, 0.06, 0.045), (0.045, -0.045, 0.09, 0.04))):
        p.append(plain(f'chip{i}', (w, 0.026, h), (x, -0.019, z), 'plastic_charcoal'))
    p.append(plain('edge', (0.17, 0.014, 0.018), (0, 0, -0.086), 'gold'))
    o = join(p, 'board_flat')
    o.rotation_euler = (math.radians(-52), 0, 0)
    o.location = (0.125, 0.135, 0.27)
    return [o]


def tray():
    p = [slab('ledge', 0.44, 0.16, 0.026, 0.02, (0, -0.317, 0.175), 'metal_soft', bevel=0, n=2)]
    for sx in (-1, 1):
        p.append(plain(f'lip{sx}', (0.02, 0.14, 0.03), (sx * 0.2, -0.317, 0.199), 'metal_soft'))
    return p


def paper():
    p = []
    for i, turn in enumerate((0.0, 0.09)):
        p.append(plain(f'stack{i}', (0.3, 0.13, 0.022), (0.0, -0.319, 0.2 + i * 0.0225), 'paper' if i else 'paper_loose', rot=(0, 0, turn)))
    return p


def drawer():
    return [box('face', (0.46, 0.03, 0.105), (0, -D / 2 - 0.018, 0.105), CREAM, bevel=0.01, segments=1),
            plain('pull', (0.16, 0.018, 0.026), (0, -D / 2 - 0.04, 0.115), FRAME)]


PARTS = {
    'shell': shell, 'lid': lid, 'panel': panel, 'side_l': lambda: side(-1), 'side_r': lambda: side(1),
    'toner': toner, 'roller': roller, 'board': board, 'tray': tray, 'paper': paper, 'drawer': drawer,
    'gear_big': lambda: gear('big', 0.09, 0.04, (-0.17, 0.115, 0.3), 9), 'gear_small': lambda: gear('small', 0.058, 0.04, (-0.02, 0.15, 0.262), 6, 'fabric_mustard'),
}

reset()
for name, build in PARTS.items():
    o = join(build(), name)
    # Every part's own origin is the printer's, so a part is in place when it has not been moved.
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
require_parts(list(PARTS))
export(budget=2500)
