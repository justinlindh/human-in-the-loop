"""Beige CRT workstation, with the office's seated keyboard and screen anchors: a bulging tube on a swivel
foot, a chunky keyboard, and a tower under the desk. Every desk in an early office repeats this model, so
only the desktop, the tube and the bezel spend triangles on round edges."""
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
from soft import front, slab

reset()
H = 0.57                         # the desktop's top
X = -0.1                         # the screen's middle
parts = [
    slab('top', 0.96, 0.5, 0.05, 0.05, (0, 0.25, H - 0.025), 'wood_honey', bevel=0.014, segments=2, n=4),
    slab('rail', 0.7, 0.03, 0.05, 0.01, (0, 0.44, H - 0.07), 'metal_dark', bevel=0, n=1),
]
for sx in (-1, 1):
    for sy in (-1, 1):
        parts.append(cyl(f'leg{sx}{sy}', 0.017, H - 0.045, (sx * 0.395, 0.25 + sy * 0.165, (H - 0.045) / 2), 'metal_dark', verts=8, bevel=0, r2=0.026, rot=(math.radians(-4 * sy), math.radians(4 * sx), 0)))


def shell(name, rings, material):
    """A rounded box running back from the viewer: rings of (depth, half width, half height, middle height)."""
    import bmesh
    from common import _finish
    n, me, bm, loops = 16, bpy.data.meshes.new(name), bmesh.new(), []
    for y, w, h, z in rings:
        loop = []
        for i in range(n):
            a = 2 * math.pi * (i + 0.5) / n
            c, s = math.cos(a), math.sin(a)
            k = (abs(c) ** 5 + abs(s) ** 5) ** (-1 / 5)     # a squarish round
            loop.append(bm.verts.new((X + w * c * k, y, z + h * s * k)))
        if loops:
            for i in range(n):
                bm.faces.new((loops[-1][i], loops[-1][(i + 1) % n], loop[(i + 1) % n], loop[i]))
        loops.append(loop)
    bm.faces.new(loops[0])
    bm.faces.new(list(reversed(loops[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    return _finish(o, name, material, 0, 1)


parts += [
    shell('case', [(0.3, 0.2, 0.17, 0.83), (0.315, 0.217, 0.187, 0.83), (0.375, 0.217, 0.187, 0.83), (0.395, 0.19, 0.165, 0.83), (0.5, 0.155, 0.135, 0.822), (0.54, 0.12, 0.105, 0.82)], 'wall_warm'),
    front('bezel', 0.4, 0.34, 0.03, 0.045, X, 0.295, 0.835, 'wall_cream', bevel=0.01, n=4),
    front('recess', 0.352, 0.268, 0.01, 0.03, X, 0.2805, 0.849, 'plastic_charcoal', n=3),
    lathe('foot', [(0.001, 0), (0.125, 0), (0.13, 0.014), (0.07, 0.03), (0.06, 0.08)], (X, 0.4, H), 'wall_trim', steps=14),
    front('power', 0.03, 0.018, 0.014, 0.006, X + 0.15, 0.276, 0.687, 'wall_trim', n=1),
    front('power_led', 0.014, 0.01, 0.012, 0.003, X + 0.11, 0.276, 0.687, 'leaf', n=1),
    slab('keyboard', 0.37, 0.145, 0.026, 0.024, (0, 0.09, H + 0.013), 'wall_trim', bevel=0.007),
    slab('mouse', 0.058, 0.09, 0.03, 0.027, (0.27, 0.085, H + 0.015), 'wall_cream', bevel=0.01),
    slab('tower', 0.165, 0.24, 0.42, 0.025, (0.26, 0.335, 0.225), 'wall_warm', bevel=0.01, n=2),
    front('tower_face', 0.148, 0.385, 0.02, 0.02, 0.26, 0.209, 0.225, 'wall_cream', n=2),
    front('tower_cd', 0.114, 0.036, 0.01, 0.006, 0.26, 0.196, 0.365, 'wall_trim', n=1),
    box('tower_floppy', (0.085, 0.008, 0.012), (0.25, 0.196, 0.305), 'plastic_charcoal', bevel=0),
    front('tower_power', 0.028, 0.028, 0.012, 0.012, 0.3, 0.195, 0.235, 'fabric_sage', n=2),
]
for i in range(3):
    parts.append(slab(f'keys{i}', 0.332 - i * 0.012, 0.03, 0.01, 0.008, (0, 0.055 + i * 0.036, H + 0.0305), 'wall_cream', bevel=0, n=1))
    parts.append(box(f'tower_vent{i}', (0.09, 0.007, 0.009), (0.26, 0.198, 0.09 + i * 0.026), 'baseboard', bevel=0))
join(parts, 'era_crt_desk')
plane('crt_screen', 0.327, 0.243, (X, 0.2745, 0.849), 'screen')
require_parts(['crt_screen'])
export()
