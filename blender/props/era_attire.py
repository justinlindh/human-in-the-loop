"""Period clothes in the chibi kit's waist, hip and neck pivot spaces, with flat shirt artwork.

The clothes are cut from the people's own body shapes (blender/lib/body.py), so they sit on the cloth."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from era import *
import sculpt
from sculpt import *
from body import *
from mathutils import Vector
reset()
if '--detail' not in sys.argv:                # the triangle targets below are for close-up renders
    sculpt.DETAIL = 0.33 if out_path().endswith('_low.glb') else 0.5


def slot(name, color):
    m = mat(color).copy()
    m.name = 'pal_' + name
    return m


shirt = slot('shirt', 'paper')
pants = slot('pants', 'wall_trim')
role = slot('role', 'fabric_teal')
trim = slot('trim', 'wall_cream')
FRONT = V(0, -1, 0)
TORSO = ((-0.27, -0.2, -0.05), (0.27, 0.2, TORSO_H + 0.08))


def on_chest(points, widths, thick, tris, name, material):
    """A flat strip lying on the chest through (x, z, lift) points."""
    F = Field((-0.13, -0.17, -0.03), (0.13, 0.0, TORSO_H + 0.05), 0.0032)
    F.add(tube([tuple(chest_at(*p)) for p in points], widths, 0.0, [thick] * len(points), [FRONT] * len(points)))
    return F.mesh(name, tris, material)


def collar(name):
    F = Field((-0.13, -0.17, TORSO_H - 0.1), (0.13, 0.12, TORSO_H + 0.06), 0.0034)
    F.add(torus((0, 0.0, TORSO_H + 0.002), 0.069, 0.013, rot(14, 0, 0), 1.0, 0.95, 1.2))
    F.cut(ellipsoid((0, -0.09, TORSO_H + 0.012), (0.018, 0.05, 0.04)), 0.004)
    for sx in (-1, 1):
        tip = [chest_at(sx * 0.046, TORSO_H - 0.03, 0.007), chest_at(sx * 0.058, TORSO_H - 0.05, 0.006)]
        F.add(tube([(sx * 0.026, -0.076, TORSO_H - 0.006), *map(tuple, tip)], [0.017, 0.024, 0.014], 0.004,
                   [0.008] * 3, [V(sx * 0.3, -1, 0.3)] * 3), 0.004)
    return F.mesh(name, 420, shirt)


def belt():
    F = Field(*TORSO, 0.0042)
    s = shell(0.013, -0.004)
    F.add(lambda p: smax(s(p), np.abs(p[..., 2] - 0.012) - 0.015, 0.004))
    y = float(chest_at(0, 0.012, 0.013)[1])
    return [F.mesh('belt', 300, mat('wood_walnut')), box('buckle', (0.042, 0.012, 0.03), (0, y, 0.012), 'gold', 0.005, 1)]


knot = Field((-0.04, -0.15, TORSO_H - 0.08), (0.04, -0.05, TORSO_H + 0.02), 0.003)
knot.add(ellipsoid(tuple(chest_at(0, TORSO_H - 0.03, 0.01)), (0.019, 0.014, 0.019), n=2.6))
join([collar('collar'), *belt(),
      knot.mesh('tie_knot', 90, role),
      on_chest([(0, 0.255, 0.008), (0, 0.13, 0.008), (0, 0.092, 0.006)], [0.013, 0.025, 0.006], 0.008, 150, 'tie_blade', role)],
     'attire_shirt')

join([collar('polo_collar'),
      on_chest([(0, 0.268, 0.002), (0, 0.235, 0.002), (0, 0.2, 0.002)], [0.011] * 3, 0.006, 80, 'polo_placket', mat('wall_trim'))],
     'attire_polo')

# A fleece gilet, zipped to the chest over the polo.
F = Field(*TORSO, 0.0044)
F.add(shell(0.017))
F.add(torus((0, 0.006, TORSO_H + 0.0), 0.078, 0.016, rot(16, 0, 0), 1.05, 0.96, 1.3), 0.006)
F.cut(lambda p: smax(np.abs(p[..., 0]) - np.interp(p[..., 2], [0.2, TORSO_H + 0.03], [0.0, 0.05]).astype(np.float32),
                     p[..., 1], 0.0), 0.005)
fleece = [F.mesh('fleece_body', 1000, mat('fabric_slate')),
          on_chest([(0, 0.2, 0.017), (0, 0.1, 0.017), (0, 0.004, 0.017)], [0.006] * 3, 0.005, 80, 'zip', mat('wall_trim')),
          box('zip_pull', (0.018, 0.012, 0.028), tuple(chest_at(0, 0.19, 0.023)), 'metal_soft', 0.004, 1)]
for s in (-1, 1):
    fleece.append(on_chest([(s * 0.052, 0.098, 0.017), (s * 0.088, 0.058, 0.017)], [0.007] * 2, 0.004, 50, 'fleece_pocket', mat('ink')))
join(fleece, 'attire_fleece')

leg = {'khaki': (0.066, 0.061, 0.055), 'cargo_l': (0.066, 0.062, 0.056), 'cargo_r': (0.066, 0.062, 0.056), 'jeans': (0.064, 0.055, 0.047)}
for kind, radii in leg.items():
    F = leg_field(radii, turn_up=kind == 'khaki')
    s = {'cargo_l': -1, 'cargo_r': 1}.get(kind)
    if s:
        F.add(rbox((s * 0.058, 0, -0.135), (0.016, 0.031, 0.042), 0.01), 0.003)
    parts = [F.mesh(kind, 340 if s else 300, pants)]
    if kind == 'khaki':                       # a pressed crease
        parts.append(box('crease', (0.006, 0.008, 0.17), (0, -0.0605, -0.11), 'baseboard', 0.002, 1, rot=(math.radians(-3), 0, 0)))
    if s:
        parts.append(box('cargo_flap', (0.02, 0.066, 0.02), (s * 0.066, 0, -0.1), 'baseboard', 0.006, 1))
    if kind == 'jeans':
        G = Field((-0.08, -0.08, -LEG_L - 0.03), (0.08, 0.08, -LEG_L + 0.06), 0.0034)
        G.add(torus((0, 0, -LEG_L + 0.016), 0.044, 0.012, flat=1.7))
        G.keep(lambda p: -p[..., 2] - LEG_L - 0.004, 0.006)
        parts.append(G.mesh('cuff', 160, mat('fabric_slate')))
    join(parts, 'attire_' + kind)

# The thick brow is the period cue.
glasses('attire_glasses', mat('wood_walnut'), rim=0.0085, brow=0.005)

F = Field((-0.07, -0.07, -0.15), (0.07, 0.08, -0.07), 0.0032)
F.add(torus((0, 0.003, -0.11), 0.042, 0.007, flat=2.0))
F.mesh('attire_cuff', 170, role)

# Worn over a hoodie, so the strap comes off the hood's roll and the card clears the pouch.
F = Field((-0.1, -0.17, 0.12), (0.1, 0.0, TORSO_H + 0.05), 0.0032)
for s in (-1, 1):
    F.add(tube([(s * 0.056, -0.112, TORSO_H + 0.0), (s * 0.036, -0.118, TORSO_H - 0.05), (s * 0.005, -0.112, TORSO_H - 0.1)],
               [0.008] * 3, 0.0, [0.005] * 3, [FRONT] * 3))
join([F.mesh('strap', 200, role),
      box('id_card', (0.056, 0.01, 0.062), (0, -0.112, 0.167), 'paper', 0.005, 1),
      box('id_stripe', (0.042, 0.004, 0.012), (0, -0.118, 0.182), role, 0.0015, 1)], 'attire_lanyard')


def flat(name, pts, color):
    if sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts))) < 0:
        pts = list(reversed(pts))
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x, 0, z) for x, z in pts], [], [tuple(range(len(pts)))])
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat(color))
    return ob


def disc(name, x, z, radius, color):
    return flat(name, [(x + radius * math.cos(i * math.tau / 12), z + radius * math.sin(i * math.tau / 12)) for i in range(12)], color)


def rect(name, x, z, w, h, color):
    return flat(name, [(x-w/2, z-h/2), (x+w/2, z-h/2), (x+w/2, z+h/2), (x-w/2, z+h/2)], color)


def print_design(name, title, subtitle, kind, accent):
    parts = [rect('field', 0, 0.145, 0.166, 0.157, 'paper')]
    if kind == 'cat':
        parts += [disc('cat', 0, 0.17, 0.031, accent),
                  flat('ears', [(-0.03, 0.178), (-0.028, 0.213), (0, 0.193), (0.028, 0.213), (0.03, 0.178)], accent),
                  disc('muzzle', 0, 0.16, 0.015, 'wall_cream')]
        for s in (-1, 1):
            parts.append(disc('eye', s * 0.011, 0.178, 0.004, 'ink'))
        parts.append(rect('parcel', 0, 0.139, 0.04, 0.026, 'cardboard'))
    elif kind == 'floppy':
        parts += [rect('disk', 0, 0.18, 0.07, 0.057, accent), rect('slot', 0, 0.197, 0.035, 0.019, 'paper'),
                  rect('label', 0, 0.162, 0.05, 0.015, 'wall_trim')]
    elif kind == 'bubble':
        parts += [rect('bubble', 0, 0.186, 0.085, 0.04, accent),
                  flat('tail', [(-0.024, 0.17), (-0.03, 0.155), (0, 0.17)], accent)]
        for x in (-0.025, 0, 0.025):
            parts.append(disc('dot', x, 0.186, 0.005, 'paper'))
    elif kind == 'calendar':
        parts += [rect('calendar', 0, 0.182, 0.066, 0.052, accent), rect('date', 0, 0.174, 0.056, 0.026, 'paper'),
                  lettering('day', 'TUE', (0, 0, 0.175), 0.019)]
    else:
        parts += [disc('seal', 0, 0.183, 0.03, accent),
                  lettering('symbol', 'OK' if kind == 'seal' else 'B', (0, 0, 0.183), 0.023, 'paper')]
    parts += [lettering('title', title, (0, 0, 0.12), 0.029), lettering('subtitle', subtitle, (0, 0, 0.09), 0.021)]
    # Each ink layer has a distinct depth before it is projected onto a curved shirt.
    for i, ob in enumerate(parts):
        ob.location.y -= i * 0.0008
    join(parts, 'badge_' + name)


print_design('parcel_paws', 'PARCEL', 'PAWS', 'cat', 'fabric_sage')
print_design('onlineland', 'OnlineLand', '50 FREE HOURS', 'floppy', 'fabric_teal')
print_design('y2k', 'Y2K', 'COMPLIANT', 'seal', 'fabric_teal')
print_design('shoutbook', 'Shoutbook', '(beta)', 'bubble', 'fabric_slate')
print_design('tuesday', 'Disrupting', 'Tuesday', 'calendar', 'fabric_mustard')
print_design('beta_forever', 'BETA', 'FOREVER', 'beta', 'fabric_teal')
print_design('weekend', '404', 'WEEKEND', 'floppy', 'fabric_slate')
print_design('ship_it', 'SHIP IT', '*ish', 'seal', 'fabric_mustard')


def ink(name, parts):
    # Only overlapping colours need separate depth; empty areas are bare fabric.
    bpy.context.view_layer.update()
    layers = []
    for ob in parts:
        corners = [ob.matrix_world @ Vector(v) for v in ob.bound_box]
        bounds = (min(v.x for v in corners), max(v.x for v in corners), min(v.z for v in corners), max(v.z for v in corners))
        depth = 0
        for (x0, x1, z0, z1), layer in layers:
            if bounds[0] < x1 and bounds[1] > x0 and bounds[2] < z1 and bounds[3] > z0:
                depth = max(depth, layer + 1)
        ob.location.y = -depth * 0.0008
        layers.append((bounds, depth))
    return join(parts, 'print_' + name)


def tee_text(text, x, z, size, color):
    curve = bpy.data.curves.new('tee_text', 'FONT')
    curve.body, curve.size = text, size
    curve.align_x = curve.align_y = 'CENTER'
    curve.resolution_u = 2
    curve.offset = size * 0.02
    ob = bpy.data.objects.new('tee_text', curve)
    bpy.context.collection.objects.link(ob)
    ob.location = (x, 0, z)
    ob.rotation_euler = (math.pi / 2, 0, 0)
    curve.materials.append(mat(color))
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.convert(target='MESH')
    return bpy.context.object


def word(text, x, z, width, height, color):
    ob = tee_text(text, x, z, 1, color)
    ob.scale.x = width / (max(v.co.x for v in ob.data.vertices) - min(v.co.x for v in ob.data.vertices))
    ob.scale.y = height / (max(v.co.y for v in ob.data.vertices) - min(v.co.y for v in ob.data.vertices))
    return ob


def arch(text, z, radius, size, color):
    parts = []
    for i, char in enumerate(text):
        angle = (i / (len(text) - 1) - 0.5) * 1.65
        if char == ' ':
            continue
        ob = tee_text(char, math.sin(angle) * radius, z + math.cos(angle) * radius, size, color)
        ob.rotation_euler.y = angle
        parts.append(ob)
    return parts


ink('parcel_paws', [
    flat('sock', [(-0.032, 0.079), (-0.051, 0.096), (-0.049, 0.163), (-0.067, 0.208),
                  (-0.052, 0.24), (-0.021, 0.215), (0.02, 0.217), (0.052, 0.24),
                  (0.068, 0.207), (0.05, 0.165), (0.033, 0.136), (0.065, 0.112),
                  (0.069, 0.09), (0.05, 0.077)], 'paper'),
    flat('ear_l', [(-0.052, 0.228), (-0.041, 0.207), (-0.059, 0.208)], 'fabric_terracotta'),
    flat('ear_r', [(0.052, 0.228), (0.041, 0.207), (0.059, 0.208)], 'fabric_terracotta'),
    disc('eye_l', -0.024, 0.193, 0.007, 'ink'), disc('eye_r', 0.024, 0.193, 0.007, 'ink'),
    flat('nose', [(-0.008, 0.179), (0.008, 0.179), (0, 0.169)], 'fabric_terracotta'),
    rect('sock_stripe', -0.006, 0.139, 0.072, 0.015, 'fabric_mustard'),
    rect('sock_stripe', -0.006, 0.116, 0.074, 0.012, 'fabric_terracotta'),
])

ink('onlineland', [
    flat('disk', [(0.01, 0.135), (0.098, 0.135), (0.098, 0.216), (0.082, 0.232), (0.01, 0.232)], 'fabric_teal'),
    rect('disk_slide', 0.054, 0.217, 0.046, 0.024, 'paper'),
    rect('disk_label', 0.054, 0.163, 0.062, 0.03, 'paper'),
])

ink('y2k', [word('Y2K', 0, 0.165, 0.213, 0.093, 'ink')])

ink('shoutbook', [
    flat('pocket', [(0.008, 0.232), (0.104, 0.232), (0.1, 0.138), (0.056, 0.118), (0.012, 0.138)], 'fabric_teal'),
    rect('pocket_hem', 0.056, 0.225, 0.096, 0.01, 'paper'),
    disc('bubble', 0.056, 0.18, 0.027, 'paper'),
    flat('tail', [(0.04, 0.172), (0.036, 0.143), (0.062, 0.162)], 'paper'),
])

ink('tuesday', [
    *arch('TUESDAY', 0.145, 0.09, 0.034, 'paper'),
    disc('mug_handle', 0.04, 0.139, 0.025, 'paper'),
    disc('handle_hole', 0.041, 0.139, 0.014, 'fabric_terracotta'),
    flat('mug', [(-0.041, 0.162), (0.035, 0.162), (0.03, 0.102), (-0.027, 0.102)], 'paper'),
    rect('sleepy_eye', -0.016, 0.141, 0.016, 0.005, 'ink'),
    rect('sleepy_eye', 0.016, 0.141, 0.016, 0.005, 'ink'),
    word('DISRUPTED', 0, 0.075, 0.161, 0.021, 'paper'),
])

pattern = []
for row, z in enumerate((0.055, 0.118, 0.181, 0.244)):
    for col, x in enumerate((-0.09, -0.028, 0.04, 0.101)):
        if row in (0, 3) and col == 3:
            continue
        if (row + col) % 2:
            pattern.append(flat('confetti', [(x - 0.021, z - 0.018), (x + 0.023, z), (x - 0.013, z + 0.024)], 'fabric_mustard'))
        else:
            pattern += [flat('zig', [(x - 0.03, z + 0.01), (x - 0.012, z + 0.024), (x + 0.012, z - 0.001),
                                      (x + 0.025, z + 0.014), (x + 0.035, z + 0.002), (x + 0.012, z - 0.02),
                                      (x - 0.013, z + 0.006), (x - 0.024, z - 0.004)], 'paper')]
ink('beta_forever', pattern)

ink('weekend', [
    word('404', 0, 0.176, 0.21, 0.1, 'wall_cream'),
    word('WEEKEND', 0, 0.093, 0.168, 0.025, 'wall_cream'),
    flat('crack', [(-0.084, 0.224), (-0.068, 0.178), (-0.059, 0.17), (-0.047, 0.119),
                   (-0.057, 0.164), (-0.074, 0.18), (-0.092, 0.224)], 'plastic_charcoal'),
    flat('crack', [(0.063, 0.22), (0.05, 0.181), (0.058, 0.162), (0.042, 0.126),
                   (0.065, 0.164), (0.056, 0.182), (0.068, 0.22)], 'plastic_charcoal'),
    rect('wear', 0.011, 0.207, 0.018, 0.005, 'plastic_charcoal'),
    rect('wear', -0.017, 0.155, 0.012, 0.007, 'plastic_charcoal'),
])

ink('ship_it', [
    *arch('SHIP IT', 0.145, 0.093, 0.035, 'fabric_teal'),
    flat('plane', [(-0.081, 0.171), (0.075, 0.204), (0.007, 0.09), (-0.014, 0.135)], 'fabric_teal'),
    flat('fold', [(-0.014, 0.135), (0.075, 0.204), (-0.007, 0.15), (-0.008, 0.107)], 'fabric_mustard'),
    word('*ish', 0.04, 0.078, 0.059, 0.025, 'ink'),
])

# A short sleeve over a bare arm, inside the kit arm's outline.
F = Field((-0.09, -0.09, -0.15), (0.09, 0.09, 0.08), 0.0035)
F.add(arm_shape(0.003))
F.keep(lambda p: -p[..., 2] - 0.107, 0.004)
G = Field((-0.09, -0.09, -ARM_L - 0.05), (0.09, 0.09, 0.0), 0.0035)
G.add(arm_shape(-0.005))
G.keep(lambda p: p[..., 2] + 0.085, 0.003)
join([F.mesh('sleeve', 220, shirt), G.mesh('bare_arm', 180, mat('skin_1'))], 'attire_tee_arm')

F = Field((-0.11, -0.11, TORSO_H - 0.05), (0.11, 0.11, TORSO_H + 0.05), 0.0034)
F.add(neckband(0.0155))
F.mesh('attire_ringer', 320, trim)

# Shoulder colour wraps the torso's sides and back along a diagonal raglan cut.
for build, width in enumerate((0.26, 0.3, 0.36)):
    F = Field(*TORSO, 0.0044)
    s = shell(0.006, -0.012, build)
    F.add(lambda p: smax(s(p), 0.225 - np.abs(p[..., 0]) * 0.3 / width - 0.65 * p[..., 2], 0.002))
    F.mesh(f'attire_raglan_{build}', 760, trim)

sleeve = []
for angle in range(0, 360, 60):
    for z in (-0.055, -0.135):
        a = math.radians(angle) + (0.35 if z < -0.1 else 0)
        ob = flat('sleeve_motif', [(-0.014, z - 0.012), (0.014, z), (-0.008, z + 0.014)],
                  'fabric_mustard' if angle % 120 else 'paper')
        for v in ob.data.vertices:
            # The arm bows back a little and narrows towards the wrist.
            h = v.co.z
            r = float(np.interp(-h, [0.004, 0.09, 0.18], ARM_R)) + 0.0025
            t = a + v.co.x / r
            v.co.x, v.co.y = math.sin(t) * r, float(np.interp(-h, [0.004, 0.09, 0.18], [0, 0.005, -0.002])) - math.cos(t) * r
        sleeve.append(ob)
join(sleeve, 'attire_pattern_sleeve')

# A kit part scales around its animated pivot, including when it contains several materials.
for ob in bpy.context.scene.objects:
    if ob.type != 'MESH':
        continue
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

export(budget=10000, zfight_kit=True)
