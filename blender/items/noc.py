"""Office shop: noc. l1 a TV on a rolling cart with a pager, l2 a dark ribbed corner with a wall of screens and a
curved desk, l3 a full operations wall with a two-tier desk and a beacon.

Screens the game draws: noc_wallN_screen (the dashboards), noc_deskN_screen (desk monitors) and noc_sign_screen
(the days-since sign). The beacon is noc_beacon_led. At levels 2 and 3 the wall of screens is an object of its
own (noc_lN_tall), which turns see-through while it stands in front of somebody. Sitters and chairs are placed by the renderer."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
from common import _finish
import bmesh
import soft
from soft import box, display, front, slab

# Shop item tiers share one footprint: back edge near y = +0.5 (against a wall), front faces -Y.
# Levels 2 and 3 have a front zone, so their desk may reach a little past y = -0.5.
BUDGET = {1: 3000, 2: 5000, 3: 7500}


def build(level, fn, name):
    reset()
    join(fn(), f'{name}_l{level}')
    export(tier_path(level), budget=BUDGET[level])


def sign(w, h, x, y, z):
    plane('noc_sign_screen', w, h, (x, y - 0.0115, z), 'screen')
    return [front('sign_frame', w + 0.09, h + 0.08, 0.04, 0.06, x, y + 0.01, z, 'wood_honey', bevel=0.008)]


def l1():
    # An AV cart: three trays between four round posts, on casters.
    cx, cy = -0.25, 0.05
    parts = []
    for i, z in enumerate((0.18, 0.62, 0.95)):
        parts.append(slab(f'cart_shelf{i}', 0.82, 0.5, 0.034, 0.07, (cx, cy, z), 'metal_soft', bevel=0.008))
    for sx in (-1, 1):
        for sy in (-1, 1):
            at = (cx + sx * 0.35, cy + sy * 0.19)
            parts.append(cyl(f'cart_post{sx}{sy}', 0.018, 0.86, (*at, 0.52), 'metal_dark', verts=8, bevel=0))
            parts.append(cyl(f'cart_wheel{sx}{sy}', 0.045, 0.034, (*at, 0.045), 'plastic_charcoal', verts=12, bevel=0, rot=(0, math.pi / 2, 0)))
    # A too-big TV strapped on top.
    parts.append(slab('tv_foot', 0.36, 0.2, 0.03, 0.06, (cx, cy + 0.06, 0.982), 'plastic_charcoal', bevel=0.007))
    parts.append(front('tv_neck', 0.12, 0.16, 0.035, 0.02, cx, cy + 0.08, 1.07, 'plastic_charcoal'))
    parts += display('noc_wall0', 1.0, 0.6, cx, cy - 0.012, 1.42, r=0.06, t=0.07)
    parts.append(front('tv_back', 0.7, 0.36, 0.04, 0.05, cx, cy + 0.076, 1.42, 'metal_dark'))
    parts.append(slab('tv_strap', 1.024, 0.13, 0.032, 0.02, (cx, cy + 0.045, 1.19), 'role_marketer', bevel=0, n=1))
    # The pager in its cradle, a coiled cable and a mug on the middle shelf; a cable box and a bag below.
    parts.append(slab('cradle', 0.16, 0.12, 0.04, 0.025, (cx + 0.2, cy - 0.08, 0.657), 'plastic_grey', bevel=0))
    parts.append(front('pager', 0.12, 0.15, 0.05, 0.03, cx + 0.2, cy - 0.08, 0.745, 'plastic_charcoal', bevel=0.008))
    plane('noc_desk0_screen', 0.08, 0.05, (cx + 0.2, cy - 0.1065, 0.768), 'screen')
    parts.append(torus('coil', 0.07, 0.013, (cx - 0.18, cy - 0.05, 0.65), 'plastic_charcoal', major_seg=14, minor_seg=5))
    parts += soft.mug('mug_', cx - 0.02, cy - 0.12, 0.637)
    parts.append(slab('cablebox', 0.3, 0.3, 0.11, 0.03, (cx - 0.21, cy, 0.252), 'plastic_charcoal', bevel=0.01))
    parts.append(soft.pad('bag', (cx + 0.16, cy, 0.302), (0.18, 0.115, 0.105), 'fabric_slate', 170, puff=0.05, voxel=0.01))
    # The days-since sign, hung on the cart's front edge.
    parts += sign(0.42, 0.14, cx, cy - 0.27, 0.8)
    # A folding chair angled at the TV.
    chair = [slab('fc_seat', 0.4, 0.38, 0.03, 0.06, (0, 0, 0.45), 'metal_soft', bevel=0.008),
             front('fc_back', 0.4, 0.28, 0.03, 0.06, 0, 0.19, 0.74, 'metal_soft', bevel=0.008)]
    for sx in (-1, 1):
        chair.append(cyl(f'fc_legf{sx}', 0.014, 0.52, (sx * 0.18, -0.12, 0.262), 'metal_dark', verts=8, bevel=0, rot=(math.radians(-12), 0, 0)))
        chair.append(cyl(f'fc_legb{sx}', 0.014, 0.88, (sx * 0.18, 0.16, 0.442), 'metal_dark', verts=8, bevel=0, rot=(math.radians(8), 0, 0)))
    return parts + place(chair, 0.85, -0.2, math.radians(35))


def arc(name, R, y0, a, near, far, z0, z1, material, n=12, bevel=0.0):
    """One curved board on a circle of radius R centred at (0, y0 + R), from angle -a to a (0 is straight
    ahead): near and far are how far its two long edges stand from the circle, toward the viewer and away."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for i in range(n + 1):
        t = -a + 2 * a * i / n
        ring = [bm.verts.new((r * math.sin(t), y0 + R - r * math.cos(t), z)) for r, z in ((R - far, z0), (R + near, z0), (R + near, z1), (R - far, z1))]
        if rings:
            for k in range(4):
                bm.faces.new((rings[-1][k], rings[-1][(k + 1) % 4], ring[(k + 1) % 4], ring[k]))
        rings.append(ring)
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    _finish(o, name, material, bevel, 1)
    return o if bevel else soft.crisp(o)


def on_arc(R, y0, a, near=0.0):
    r = R + near
    return r * math.sin(a), y0 + R - r * math.cos(a)


def curved_desk(R, y0, a, ribs):
    """A solid curved desk: a pale top over a ribbed front, as the wall behind it."""
    parts = [arc('desk_top', R, y0, a, 0.21, 0.21, 0.695, 0.745, 'wood_honey', bevel=0.014),
             arc('desk_body', R, y0, a - 0.012, 0.165, 0.13, 0.05, 0.695, 'noc_panel'),
             arc('desk_kick', R, y0, a - 0.03, 0.13, 0.1, 0.0, 0.05, 'plastic_charcoal')]
    for i in range(ribs):
        t = (a - 0.05) * (2 * i / (ribs - 1) - 1)
        parts.append(front(f'desk_rib{i}', 0.03, 0.6, 0.02, 0.008, *on_arc(R, y0, t, 0.168), 0.372, 'plastic_charcoal', n=1))
        parts[-1].rotation_euler.z = t
    return parts


def panel(W, H, y):
    """The dark ribbed wall behind the screens, its front at depth y, with a strip of light down each side."""
    parts = [front('panel', W, H, 0.05, 0.15, 0, y + 0.025, H / 2, 'noc_panel', bevel=0.02, n=5)]
    n = 13
    for i in range(n):
        parts.append(box(f'rib{i}', (0.03, 0.02, H - 0.16), ((W - 0.5) * (i / (n - 1) - 0.5), y - 0.006, H / 2), 'plastic_charcoal', bevel=0))
    for sx in (-1, 1):
        parts.append(front(f'glow{sx}', 0.036, H - 0.45, 0.03, 0.016, sx * (W / 2 - 0.09), y - 0.01, H / 2, 'neon_cyan', n=1))
    return parts + panel_back(W, H, y + 0.05)


def panel_back(W, H, back):
    """What shows from behind: a frame of metal rails, and a vented box with its cables running down. It
    reaches 0.03 past the panel, whose back is at depth back: the game fits the item to its tiles by its
    size, so a deeper one is drawn smaller."""
    parts = []
    for sx in (-1, 1):
        parts.append(front(f'panel_strut{sx}', 0.1, H - 0.24, 0.02, 0.02, sx * W * 0.32, back + 0.009, H / 2, 'metal_soft', n=1))
    for k, z in enumerate((H * 0.24, H * 0.84)):
        parts.append(front(f'panel_rail{k}', W - 0.3, 0.08, 0.014, 0.02, 0, back + 0.006, z, 'metal_soft', n=1))
    z, h = H * 0.56, 0.5
    parts.append(front('panel_box', 0.86, h, 0.026, 0.05, 0, back + 0.012, z, 'plastic_grey', n=3))
    for k in range(4):
        parts.append(front(f'panel_vent{k}', 0.62, 0.035, 0.006, 0.01, 0, back + 0.027, z + 0.135 - k * 0.09, 'plastic_charcoal', n=1))
    for k, x in enumerate((-0.2, -0.12, 0.16)):
        parts.append(front(f'panel_cable{k}', 0.036, z - h / 2 + 0.02, 0.02, 0.01, x, back + 0.016, (z - h / 2) / 2 + 0.01, 'laminate', n=1))
    return parts


def desk_monitors(R, angles, y0, W, H):
    parts = []
    for k, a in enumerate(angles):
        x, y = on_arc(R, y0, a, -0.08)
        parts += soft.monitor(f'dm{k}', x, y, 0.745, rz=a, W=W, H=H, screen=f'noc_desk{k}_screen')
    return parts


def keyboards(R, angles, y0):
    return [slab(f'kbd{k}', 0.32, 0.12, 0.02, 0.025, (*on_arc(R, y0, a, 0.1), 0.755), 'metal_soft', bevel=0, rot=(0, 0, a)) for k, a in enumerate(angles)]


def l2():
    parts = panel(2.8, 2.1, 0.39)
    for i in range(6):
        parts += display(f'noc_wall{i}', 0.85, 0.51, (i % 3 - 1) * 0.875, 0.345, 1.5 if i < 3 else 0.975)
    parts += sign(0.94, 0.2, 0.0, 0.36, 1.915)
    parts += curved_desk(2.6, -0.5, 0.42, 13)
    parts += desk_monitors(2.6, (-0.26, 0.0, 0.26), -0.5, 0.42, 0.26)
    parts += keyboards(2.6, (-0.13, 0.13), -0.5)
    return parts + soft.mug('mug_', 0.98, -0.42, 0.745)


def l3():
    parts = panel(2.8, 2.4, 0.41)
    # A big centre screen with two by two tiles each side, and a ticker strip under it.
    parts += display('noc_wall0', 1.1, 0.76, 0.0, 0.36, 1.55, r=0.06)
    for i in range(8):
        side, row, col = (-1 if i < 4 else 1), (i % 4) // 2, i % 2
        parts += display(f'noc_wall{i + 1}', 0.4, 0.46, side * (0.785 + col * 0.415), 0.37, (1.8, 1.3)[row], r=0.04, bevel=0, t=0.05, edge=0.025)
    parts += display('noc_wall9', 1.1, 0.15, 0.0, 0.37, 1.045, r=0.04, bevel=0, t=0.05, edge=0.025)
    parts += sign(1.06, 0.24, 0.0, 0.38, 2.17)
    parts.append(cyl('beacon_post', 0.022, 0.3, (1.3, 0.33, 2.44), 'metal_dark', verts=8, bevel=0))
    parts.append(cyl('beacon_cup', 0.06, 0.035, (1.3, 0.33, 2.585), 'metal_dark', verts=12, bevel=0))
    # Two tiers: a raised counter behind the curved front desk.
    parts.append(slab('tier_body', 2.36, 0.14, 0.93, 0.05, (0, 0.18, 0.465), 'noc_panel', bevel=0))
    parts.append(slab('tier_top', 2.44, 0.22, 0.045, 0.08, (0, 0.18, 0.9675), 'wood_honey', bevel=0.012, n=4))
    for k, x in enumerate((-0.84, -0.28, 0.28, 0.84)):
        parts += display(f'noc_desk{4 + k}', 0.4, 0.25, x, 0.17, 1.17, r=0.025, t=0.035, edge=0.018, bevel=0, n=2)
        parts.append(front(f'tm_neck{k}', 0.07, 0.1, 0.025, 0.01, x, 0.218, 1.04, 'metal_soft', n=1))
        parts.append(slab(f'tm_foot{k}', 0.2, 0.13, 0.016, 0.05, (x, 0.2, 0.998), 'plastic_white', bevel=0))
    parts += curved_desk(2.4, -0.52, 0.48, 14)
    parts += desk_monitors(2.4, (-0.32, -0.11, 0.11, 0.32), -0.52, 0.42, 0.26)
    return parts + keyboards(2.4, (-0.22, 0.0, 0.22), -0.52)


def is_wall(name):
    return name.startswith(('panel', 'rib', 'glow', 'noc_wall', 'sign_', 'beacon_'))


WALL_SCREENS = ('noc_wall', 'noc_sign', 'noc_beacon')

build(1, l1, 'noc')
reset()
soft.split_tall(l2(), 'noc_l2', is_wall, WALL_SCREENS)
export(tier_path(2), budget=BUDGET[2])
reset()
uvsphere('noc_beacon_led', 0.065, (1.3, 0.33, 2.645), 'led_red', seg=10, rings=6)
soft.split_tall(l3(), 'noc_l3', is_wall, WALL_SCREENS)
export(tier_path(3), budget=BUDGET[3])
