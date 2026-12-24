'''The office fridge: fridge_old (round shoulders, mint, a chrome lever), fridge_white (the plain one with
a freezer on top that every office shares) and fridge_smart (steel, with a screen nobody asked for).

Each is a hollow box with lit shelves behind a door that opens. Named parts:
  <model>         the box, the liner, the shelves and most of the food
  fridge_lunch    the lunch box that goes missing, and fridge_iou, the note left where it stood
  fridge_door     the door, its middle at x = 0, so that it can hang from either side
  fridge_handle   on the door's right as you face it; turned half round for a door hung the other way
  fridge_magnets  on the door, and the last thing to land when it is put together
  fridge_sign_screen, fridge_log_screen   the sign on the door and the sheet taped under it (the game
                  draws what they say)
  fridge_panel_screen   the smart one's screen
The back edge is near y = +0.36, the front faces -Y.
'''
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
from soft import box, crisp, front, slab, pipe
import bmesh
from mathutils import Vector

OUT = os.path.dirname(os.path.abspath(out_path()))
W, BACK = 0.76, 0.34
LIP = -0.24                      # where the box ends and the door begins


def loop(w, h, r, z0, n=5, foot=0.02):
    '''A front view's outline, anticlockwise: rounded by r at the top and by foot at the floor.'''
    pts = []
    for cx, cz, rr, a0 in ((w / 2, z0 + h, r, 0), (-w / 2, z0 + h, r, 90), (-w / 2, z0, foot, 180), (w / 2, z0, foot, 270)):
        ox, oz = cx - math.copysign(rr, cx), cz + (rr if cz == z0 else -rr)
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((ox + rr * math.cos(a), oz + rr * math.sin(a)))
    return pts


def mesh(name, material, build, smooth=40):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    build(bm)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(material))
    me.shade_smooth()
    return crisp(o, smooth)


def ring(bm, pts, y):
    return [bm.verts.new((x, y, z)) for x, z in pts]


def bridge(bm, a, b):
    for i in range(len(a)):
        j = (i + 1) % len(a)
        bm.faces.new((a[i], a[j], b[j], b[i]))


def cabinet(name, H, r, z0, inner, material):
    '''The outside with its rounded back edge and front rim. inner: (w, h, r, z0) of the opening.'''
    def build(bm):
        rows = [ring(bm, loop(W - 0.05, H - 0.025, max(0.02, r - 0.025), z0), BACK), ring(bm, loop(W, H, r, z0), BACK - 0.03),
                ring(bm, loop(W, H, r, z0), LIP + 0.012), ring(bm, loop(W - 0.02, H - 0.01, r, z0), LIP), ring(bm, loop(*inner), LIP)]
        bm.faces.new(rows[0])
        for a, b in zip(rows, rows[1:]):
            bridge(bm, b, a)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bm.faces[0].normal.y < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return mesh(name, material, build)


def liner(name, inner, depth, material):
    def build(bm):
        a, b = ring(bm, loop(*inner), LIP), ring(bm, loop(inner[0] - 0.02, inner[1] - 0.02, inner[2], inner[3] + 0.01), depth)
        bridge(bm, a, b)
        bm.faces.new(b)
        bm.normal_update()
        for f in bm.faces:   # seen from inside
            c = f.calc_center_median()
            to = Vector((0, LIP - 0.4, inner[3] + inner[1] / 2)) - c
            if f.normal.dot(to) < 0:
                f.normal_flip()
    return mesh(name, material, build)


def leafed(name, H, r, z0, t, material, seal='laminate'):
    '''The door: a slab with soft front edges, closing over the rim, and its grey seal behind.'''
    y = LIP - 0.012
    def build(bm):
        rows = [ring(bm, loop(W, H, r, z0), y), ring(bm, loop(W, H, r, z0), y - t + 0.03),
                ring(bm, loop(W - 0.018, H - 0.009, r, z0 + 0.004, foot=0.03), y - t + 0.009), ring(bm, loop(W - 0.06, H - 0.03, max(0.02, r - 0.02), z0 + 0.012, foot=0.03), y - t)]
        bm.faces.new(rows[0])
        for a, b in zip(rows, rows[1:]):
            bridge(bm, a, b)
        bm.faces.new(rows[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return [mesh(name, material, build), front(f'{name}_seal', W - 0.07, H - 0.07, 0.012, max(0.03, r - 0.03), 0, y + 0.006, z0 + H / 2, seal)]


def carton(p, x, y, z, w, h, color, top='paper_sheet'):
    '''A milk carton with its folded roof.'''
    return [box(f'{p}_box', (w, w, h), (x, y, z + h / 2), color, bevel=0.006, segments=1),
            prism(f'{p}_roof', [(-w / 2, z + h), (w / 2, z + h), (0.006, z + h + w * 0.55), (-0.006, z + h + w * 0.55)], w * 0.96, (x, y, 0), top, bevel=0),
            box(f'{p}_fold', (0.012, w * 0.96, 0.03), (x, y, z + h + w * 0.55 + 0.012), top, bevel=0)]


def tub(p, x, y, z, w, d, h, body, lid):
    return [slab(f'{p}_tub', w, d, h, 0.02, (x, y, z + h / 2), body, bevel=0.006, n=2), slab(f'{p}_lid', w + 0.012, d + 0.012, 0.018, 0.024, (x, y, z + h + 0.008), lid, bevel=0.005, n=2)]


def can(p, x, y, z, color):
    return [cyl(f'{p}_can', 0.03, 0.105, (x, y, z + 0.0525), color, verts=10, bevel=0.007, segments=1), cyl(f'{p}_rim', 0.022, 0.004, (x, y, z + 0.107), 'metal_soft', verts=10, bevel=0)]


def jar(p, x, y, z, inside, lid='fabric_terracotta'):
    return [lathe(f'{p}_jar', [(0.001, 0), (0.038, 0), (0.042, 0.012), (0.042, 0.085), (0.033, 0.1), (0.001, 0.1)], (x, y, z), inside, steps=10), cyl(f'{p}_cap', 0.036, 0.022, (x, y, z + 0.11), lid, verts=10, bevel=0.004, segments=1)]


def takeaway(p, x, y, z):
    '''The folded box that rice comes in.'''
    return [cyl(f'{p}_pail', 0.052, 0.1, (x, y, z + 0.05), 'paper_sheet', verts=4, bevel=0.005, r2=0.072, rot=(0, 0, math.pi / 4), segments=1),
            torus(f'{p}_wire', 0.045, 0.003, (x, y, z + 0.1), 'metal_dark', rot=(math.pi / 2, 0, 0.4), major_seg=10, minor_seg=3)]


def inside(z0, h, look):
    '''Three wire shelves of food, a crisper drawer and the lamp. Returns parts; leaves fridge_lunch and
    fridge_iou apart.'''
    w, back, lip = W - 0.13, 0.24, LIP + 0.05
    d, mid = back - lip, (back + lip) / 2
    parts, tops = [], []
    for i, k in enumerate((0.22, 0.47, 0.72)):
        z = z0 + h * k
        parts.append(slab(f'shelf{i}', w, d, 0.014, 0.02, (0, mid, z), 'fridge_lit', bevel=0, n=1))
        parts.append(box(f'edge{i}', (w, 0.014, 0.024), (0, lip, z), 'metal_soft', bevel=0))
        tops.append(z + 0.007)
    parts.append(front('crisper', w - 0.02, h * 0.22 - 0.05, 0.3, 0.02, 0, 0.02, z0 + h * 0.11, 'fabric_teal' if look == 'old' else 'water', bevel=0.006))
    parts.append(front('crisper_pull', 0.2, 0.022, 0.03, 0.01, 0, -0.14, z0 + h * 0.15, 'paper'))
    f, r = -0.1, 0.1   # the front row, the back row
    a, b, c = tops
    parts += carton('oat', -0.24, f, a, 0.085, 0.16, 'fabric_mustard') + jar('pickle', -0.1, r, a, 'leaf_light', 'leaf_dark') + tub('soup', 0.16, 0.02, a, 0.2, 0.17, 0.09, 'marker_orange', 'fabric_navy')
    parts += takeaway('rice', -0.24, 0.02, b) + carton('juice', 0.22, 0.06, b, 0.075, 0.13, 'marker_orange')
    parts += can('soda0', 0.22, f, c, 'fabric_navy') + can('soda1', 0.145, f, c, 'marker_orange') + can('soda2', 0.2, r - 0.05, c, 'fabric_navy')
    parts += tub('leftover', -0.17, 0.02, c, 0.22, 0.18, 0.06, 'leaf_light', 'paper')
    # The original yogurt from the sign, at the back, with something growing out of it.
    parts += [cyl('yogurt', 0.03, 0.06, (0.02, r + 0.05, c + 0.03), 'paper', verts=10, bevel=0.004, r2=0.037, segments=1), uvsphere('fuzz', 0.032, (0.02, r + 0.05, c + 0.066), 'leaf', seg=8, rings=5, scale=(1, 1, 0.7))]
    parts.append(box('lamp', (0.26, 0.06, 0.014), (0, 0.0, z0 + h - 0.02), 'lamp', bevel=0))
    x = -0.03
    lunch = tub('lunch', x, -0.05, b, 0.22, 0.15, 0.1, 'fabric_rose', 'fabric_plum')
    lunch += [torus('lunch_grip', 0.035, 0.007, (x, -0.05, b + 0.125), 'fabric_plum', rot=(math.pi / 2, 0, 0), major_seg=10, minor_seg=4), front('lunch_tag', 0.1, 0.05, 0.004, 0.008, x, -0.129, b + 0.055, 'paper')]
    join(lunch, 'fridge_lunch')
    note = [box('iou_card', (0.12, 0.004, 0.1), (x, -0.05, b + 0.05), 'turn', bevel=0, rot=(-0.25, 0, 0.08)), box('iou_line', (0.07, 0.003, 0.01), (x, -0.066, b + 0.062), 'ink', bevel=0, rot=(-0.25, 0, 0.08)),
            box('iou_line2', (0.05, 0.003, 0.01), (x - 0.01, -0.0605, b + 0.038), 'ink', bevel=0, rot=(-0.25, 0, 0.08)), uvsphere('crumb0', 0.009, (x - 0.07, -0.08, b + 0.006), 'wood_honey', seg=5, rings=3), uvsphere('crumb1', 0.007, (x + 0.08, -0.03, b + 0.005), 'wood_honey', seg=5, rings=3)]
    join(note, 'fridge_iou')
    return parts


def door_racks(z0, h, y):
    '''What the door carries on its inside: two racks of bottles.'''
    parts = []
    for i, k in enumerate((0.14, 0.5)):
        z = z0 + h * k
        parts += [box(f'rack{i}', (0.54, 0.075, 0.014), (0, y + 0.045, z), 'paper', bevel=0), box(f'rail{i}', (0.54, 0.012, 0.055), (0, y + 0.082, z + 0.035), 'metal_soft', bevel=0)]
        for j, (x, col, cap, tall) in enumerate([(-0.2, 'fabric_terracotta', 'paper', 0.17), (-0.09, 'fabric_mustard', 'leaf_dark', 0.14), (0.05, 'leaf_dark', 'gold', 0.2), (0.18, 'paper', 'marker_blue', 0.17)][i:3 + i]):
            parts.append(lathe(f'bottle{i}{j}', [(0.001, 0), (0.028, 0), (0.03, 0.01), (0.03, tall * 0.6), (0.013, tall * 0.8), (0.013, tall), (0.001, tall)], (x, y + 0.042, z + 0.007), col, steps=9))
            parts.append(cyl(f'bcap{i}{j}', 0.015, 0.02, (x, y + 0.042, z + tall + 0.012), cap, verts=8, bevel=0))
    return parts


def magnets(text, x, z, y, size=0.15):
    '''Fat letters, a little askew.'''
    parts, cols = [], ['marker_blue', 'marker_orange', 'marker_green', 'marker_purple']
    for i, ch in enumerate(text):
        curve = bpy.data.curves.new(f'm{i}', 'FONT')
        curve.body, curve.size, curve.resolution_u = ch, size, 2
        curve.align_x = curve.align_y = 'CENTER'
        curve.extrude, curve.offset = 0.008, 0.005   # as thick as a toy's, and fatter than the typeface
        curve.materials.append(mat(cols[i % 4]))
        o = bpy.data.objects.new(f'm{i}', curve)
        bpy.context.collection.objects.link(o)
        o.location = (x + i * size * 0.84, y - 0.009, z + (0.012 if i % 2 else 0))
        o.rotation_euler = (math.pi / 2, (-1) ** i * 0.12, 0)
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target='MESH')
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        parts.append(crisp(bpy.context.object))
    return parts


def dots(spots, y):
    return [cyl(f'dot{i}', 0.02, 0.014, (x, y - 0.007, z), col, verts=12, bevel=0.004, rot=(math.pi / 2, 0, 0), segments=1) for i, (x, z, col) in enumerate(spots)]


def sheet(name, w, h, x, z, y):
    '''A sheet of paper the game writes on.'''
    return plane(name, w, h, (x, y - 0.003, z), 'paper_sheet')


def fridge(look):
    reset()
    model = f'fridge_{look}'
    H, r, body, z0 = {'old': (1.42, 0.17, 'fabric_sage', 0.06), 'white': (1.56, 0.045, 'pot_cream', 0.05), 'smart': (1.62, 0.03, 'metal_soft', 0.05)}[look]
    freezer = 0 if look == 'old' else 0.4
    dh = H - freezer                    # the door's height
    opening = (W - 0.1, dh - 0.12, max(0.02, r - 0.05), z0 + 0.06)
    parts = [cabinet('cabinet', H, r, z0, opening, body), liner('liner', opening, 0.27, 'fridge_lit')]
    parts += inside(opening[3], opening[1], look)
    parts += [box('kick', (W - 0.08, BACK - LIP - 0.06, z0 + 0.02), (0, 0.06, (z0 + 0.02) / 2), 'metal_dark', bevel=0)]
    y = LIP - 0.012 - 0.085              # the door's face
    door = leafed('leaf', dh - 0.012, r, z0, 0.085, body) + door_racks(z0, dh, LIP - 0.012)
    hx = W / 2 - 0.075
    if look == 'old':
        # A lever on a chrome plate, a badge, and the brand's stripe.
        handle = [front('plate', 0.05, 0.2, 0.012, 0.02, hx, y - 0.004, 0.92, 'metal_soft', bevel=0.004), pipe('lever', [(hx, y - 0.015, 0.98), (hx, y - 0.05, 0.96), (hx, y - 0.055, 0.86), (hx, y - 0.045, 0.78)], [0.016, 0.017, 0.015, 0.012], 'metal_soft', 150)]
        door += [front('badge', 0.2, 0.045, 0.012, 0.02, 0, y - 0.004, 1.32, 'metal_soft', bevel=0.004)]
        parts += [box(f'foot{s}{t}', (0.05, 0.05, 0.05), (s * 0.3, t, 0.025), 'metal_dark', bevel=0) for s in (-1, 1) for t in (-0.15, 0.27)]
        text, mx, mz = 'C:\\', -0.2, 1.17
        sign, log = (0.38, 0.285, -0.07, 0.9), (0.32, 0.4, -0.06, 0.555)
        spots = [(-0.07, 1.05, 'fabric_terracotta'), (0.2, 1.2, 'gold')]
    else:
        # The freezer's own door never opens.
        fz = z0 + dh
        parts += leafed('freezer', freezer, r, fz, 0.085, body)
        bar = 'plastic_grey' if look == 'white' else 'metal_dark'
        handle = [front('grip', 0.032, 0.42 if look == 'white' else 0.62, 0.028, 0.014, hx, y - 0.036, fz - (0.29 if look == 'white' else 0.4), bar, bevel=0.007)] + [box(f'post{s}', (0.022, 0.036, 0.03), (hx, y - 0.014, fz - (0.29 if look == 'white' else 0.4) + s * (0.17 if look == 'white' else 0.26)), bar, bevel=0) for s in (-1, 1)]
        parts += [front('fgrip', 0.032, 0.2, 0.028, 0.014, hx, y - 0.036, fz + 0.15, bar, bevel=0.007)] + [box(f'fpost{s}', (0.022, 0.036, 0.026), (hx, y - 0.014, fz + 0.15 + s * 0.07), bar, bevel=0) for s in (-1, 1)]
        if look == 'white':
            text, mx, mz = 'LGTM', -0.21, 1.125
            sign, log = (0.38, 0.285, -0.08, 0.84), (0.32, 0.4, -0.07, 0.495)
            spots = [(-0.08, 0.99, 'fabric_terracotta'), (0.18, 0.8, 'gold')]
            # What ends up on top of every office fridge.
            parts += [box('cereal', (0.17, 0.07, 0.25), (-0.2, 0.12, z0 + H + 0.125), 'marker_orange', bevel=0.005, segments=1), box('cereal_face', (0.12, 0.004, 0.1), (-0.2, 0.083, z0 + H + 0.14), 'paper', bevel=0),
                      box('biscuits', (0.26, 0.17, 0.07), (0.13, 0.1, z0 + H + 0.035), 'fabric_teal', bevel=0.006, segments=1), box('bread', (0.2, 0.12, 0.09), (0.12, 0.1, z0 + H + 0.115), 'wood_honey', bevel=0.03, segments=2)]
        else:
            text, mx, mz = 'LGTM', -0.21, 0.42
            sign, log = (0.28, 0.21, -0.13, 0.715), (0.24, 0.3, 0.145, 0.67)
            spots = [(-0.13, 0.828, 'fabric_terracotta')]
            # The screen, let into the door at eye height.
            door += [front('bezel', 0.44, 0.34, 0.02, 0.025, -0.04, y - 0.004, 1.04, 'plastic_charcoal', bevel=0.005)]
            plane('fridge_panel_screen', 0.4, 0.3, (-0.04, y - 0.016, 1.04), 'screen')
            parts += [box('strip', (0.3, 0.008, 0.012), (-0.06, y - 0.004, fz + 0.05), 'neon_cyan', bevel=0)]
    join(parts, model)
    join(door, 'fridge_door')
    join(handle, 'fridge_handle')
    join(magnets(text, mx, mz, y) + dots(spots, y - 0.006), 'fridge_magnets')
    sheet('fridge_sign_screen', *sign, y)
    sheet('fridge_log_screen', *log, y)
    require_parts([model, 'fridge_door', 'fridge_handle', 'fridge_magnets', 'fridge_sign_screen', 'fridge_log_screen', 'fridge_lunch', 'fridge_iou'])
    export(os.path.join(OUT, f'{model}.glb'), budget=5000)


for look in ('old', 'white', 'smart'):
    fridge(look)
