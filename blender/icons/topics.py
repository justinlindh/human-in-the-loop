"""The things pictured for product categories, approaches, audiences and sizes, AI vendors, research, training, eras and review
outlets, the marks over people's heads and the mood faces. They exist only as pictures. A function named kind_id builds the picture `kind.id` (cat_notes makes cat.notes) in the
current scene, Z up, facing -Y. Helpers start with an underscore.

Shapes are few and fat, with wide round edges, so they read at 24 px. items.mjs notes a fingerprint of
each function with the helpers and the palette colours it names, to tell when its picture is out of date."""
import math

import bmesh
import bpy
from common import box, cyl, lathe, mat, soften, torus, uvsphere

# Camera yaw and pitch for things with a face to the front, for marks and for moods; the rest use render_items.VIEW.
FACE = (28, 18)
MARK = (14, 10)
MOOD = (6, 6)
VIEWS = {'cat.notes': FACE, 'cat.email': FACE, 'cat.pm': FACE, 'cat.crm': FACE, 'cat.devtools': FACE, 'cat.accounting': FACE,
         'cat.video': FACE, 'cat.security': FACE, 'cat.recruiting': (22, 14), 'cat.support': (30, 14), 'cat.design': (20, 16),
         'cat.analytics': (26, 20), 'cat.legal': (34, 28), 'cat.hr': (24, 14), 'research.ci_cd': (24, 16),
         'research.red_team_suite': (30, 14), 'research.design_system': (24, 18), 'research.observability': (20, 14),
         'research.squish': (30, 18), 'research.onboarding_kit': (30, 34), 'train.conference': (30, 14), 'train.course': (32, 26),
         'era.preinternet': (30, 18), 'era.dotcom': (18, 14), 'era.web2': (24, 16), 'era.classic': (24, 24), 'era.chatgbt': (24, 14),
         'era.agents': (26, 14), 'era.consolidation': (22, 14), 'era.plateau': (24, 22),
         'press.techcrunchy': (22, 16), 'press.vergence': (12, 10), 'press.hackerolds': (20, 12), 'press.wiredish': (18, 12),
         'press.byteregister': (26, 20), 'press.desktopreview': (26, 14), 'press.sharewarecircular': (18, 12),
         'angle.boxed': (30, 18), 'angle.web': (20, 14), 'angle.mobile': (24, 14), 'angle.api': (14, 10), 'angle.freemium': (30, 24),
         'angle.onprem': (32, 20), 'angle.copilot': (20, 10), 'angle.agent': (20, 8), 'angle.summarizer': (30, 24),
         'angle.workflow': (34, 22), 'angle.native': (20, 14), 'angle.voice': (20, 14), 'angle.vertical': (24, 14),
         'audience.everybody': (16, 24), 'audience.fans': (14, 10), 'audience.companies': (30, 16),
         'model.claudius': (16, 8), 'model.chatgbt': (16, 10), 'model.gemenai': (16, 12), 'model.grokk': (18, 12),
         'model.llamarama': (34, 10), 'model.deepsleep': (16, 10), 'model.mistrale': (16, 10),
         'mark.sweat': MARK, 'mark.sparkle': MARK, 'mark.storm': MARK, 'mark.lightbulb': MARK, 'mark.heart': MARK, 'mark.zzz': MARK,
         'mark.exclamation': MARK, 'mark.music': MARK, 'mark.typing': MARK, 'mark.tired': MARK, 'mark.music_like': MARK,
         'mark.music_dislike': MARK, 'mark.study': MARK, 'mood.ok': MOOD, 'mood.coasting': MOOD, 'mood.burnout': MOOD, 'mood.away': MARK}
FRONT = (math.pi / 2, 0, 0)


def _slab(name, pts, depth, y, material, bevel=0.04, segments=4):
    """An outline [(x, z), ...] given thickness along Y, centred on y."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    a, b = [[bm.verts.new((x, y + s * depth / 2, z)) for x, z in pts] for s in (-1, 1)]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((a[j], a[i], b[i], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(material))
    return soften(o, bevel, segments)


def _tube(name, pts, r, material):
    """A round bar along a line of points, with round ends."""
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = r
    curve.bevel_resolution = 5
    line = curve.splines.new('POLY')
    line.points.add(len(pts) - 1)
    for p, at in zip(line.points, pts):
        p.co = (*at, 1)
    o = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(o)
    curve.materials.append(mat(material))
    for i, at in enumerate((pts[0], pts[-1])):
        uvsphere(f'{name}end{i}', r, at, material, seg=16, rings=10)
    return o


def _arc(cx, cz, r, a0, a1, y=0.0, n=28):
    """Points of an arc facing the front, angles in degrees, anticlockwise from +X."""
    return [(cx + r * math.cos(t), y, cz + r * math.sin(t)) for t in (math.radians(a0 + (a1 - a0) * i / n) for i in range(n + 1))]


def _round(w, h, r, cx=0.0, cz=0.0, n=6):
    """The outline of a rectangle with round corners."""
    out = []
    for sx, sz, a in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        out += [(cx + sx * (w / 2 - r) + r * math.cos(math.radians(a + 90 * i / n)),
                 cz + sz * (h / 2 - r) + r * math.sin(math.radians(a + 90 * i / n))) for i in range(n + 1)]
    return out


def _bar(name, w, x, z, y, material, h=0.075):
    """A raised line of writing."""
    box(name, (w, 0.05, h), (x, y, z), material, bevel=0.02, segments=3)


def _tick(name, x, z, y, s, material, r=0.035):
    _tube(name, [(x - 0.5 * s, y, z), (x - 0.12 * s, y, z - 0.38 * s), (x + 0.55 * s, y, z + 0.42 * s)], r, material)


def _person(p, x, y, shirt, skin, hair, bun=False):
    """A peg figure like the people of the kit's menu picture."""
    lathe(f'{p}body', [(0.001, 0), (0.27, 0), (0.31, 0.04), (0.31, 0.12), (0.27, 0.38), (0.19, 0.54), (0.1, 0.6), (0.001, 0.61)], (x, y, 0), shirt, steps=40)
    uvsphere(f'{p}head', 0.25, (x, y, 0.8), skin, seg=32, rings=20)
    uvsphere(f'{p}hair', 0.27, (x, y + 0.045, 0.855), hair, seg=32, rings=20, scale=(1, 0.98, 0.9))
    if bun:
        uvsphere(f'{p}bun', 0.12, (x, y + 0.06, 1.13), hair, seg=24, rings=14)
    for sx in (-1, 1):
        uvsphere(f'{p}eye{sx}', 0.034, (x + sx * 0.085, y - 0.236, 0.79), 'eye', seg=14, rings=10, scale=(1, 0.6, 1.25))


def _heart(name, x, z, s, y, material):
    pts = []
    for i in range(48):
        t = 2 * math.pi * i / 48
        pts.append((x + s * 16 * math.sin(t) ** 3 / 17, z + s * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 17))
    _slab(name, pts, 0.16, y, material, bevel=0.05)


# Product categories

def cat_notes():
    _slab('back', _round(0.96, 1.16, 0.1, 0, 0.6), 0.2, 0.0, 'role_marketer', bevel=0.05)
    _slab('page', _round(0.82, 0.92, 0.06, 0, 0.53), 0.06, -0.1, 'paper_sheet', bevel=0.02)
    for i in range(4):
        torus(f'ring{i}', 0.085, 0.03, (-0.3 + i * 0.2, -0.06, 1.16), 'metal_dark', rot=(0, math.pi / 2, 0), major_seg=24, minor_seg=10)
    for i, w in enumerate((0.58, 0.58, 0.34)):
        _bar(f'line{i}', w, -0.29 + w / 2, 0.8 - i * 0.2, -0.13, 'role_engineer')
    lean = (0, math.radians(-32), 0)
    cyl('pencil', 0.085, 0.72, (0.4, -0.3, 0.52), 'role_designer', verts=6, bevel=0.012, rot=lean)
    s, c = math.sin(math.radians(-32)), math.cos(math.radians(-32))
    cyl('wood', 0.085, 0.16, (0.4 - s * 0.44, -0.3, 0.52 - c * 0.44), 'wood_light', verts=6, r2=0.03, bevel=0, rot=(0, math.radians(148), 0))
    uvsphere('lead', 0.036, (0.4 - s * 0.52, -0.3, 0.52 - c * 0.52), 'ink')
    cyl('rubber', 0.088, 0.12, (0.4 + s * 0.4, -0.3, 0.52 + c * 0.4), 'paper', verts=16, bevel=0.03, rot=lean)


def cat_email():
    _slab('letter', _round(1.3, 0.92, 0.1, 0, 0.46), 0.24, 0.0, 'role_engineer', bevel=0.06)
    _slab('flap', [(-0.6, 0.9), (-0.06, 0.38), (0.06, 0.38), (0.6, 0.9)], 0.1, -0.13, 'paper', bevel=0.035)
    _heart('seal', 0, 0.45, 0.17, -0.2, 'led_red')


def cat_pm():
    _slab('board', _round(0.98, 1.2, 0.1, 0, 0.6), 0.16, 0.0, 'wood_honey', bevel=0.05)
    _slab('sheet', _round(0.8, 0.96, 0.05, 0, 0.54), 0.05, -0.09, 'paper', bevel=0.02)
    _slab('clip', _round(0.46, 0.2, 0.07, 0, 1.14), 0.16, -0.07, 'metal_dark', bevel=0.04)
    for i, c in enumerate(('role_support', 'role_support', 'role_marketer')):
        z = 0.84 - i * 0.27
        if i < 2:
            _tick(f'tick{i}', -0.22, z, -0.15, 0.2, c, r=0.04)
        else:
            _slab(f'todo{i}', _round(0.18, 0.18, 0.04, -0.22, z), 0.06, -0.13, c, bevel=0.02)
        _bar(f'row{i}', 0.36, 0.13, z, -0.13, 'plastic_grey')


def cat_support():
    _tube('band', _arc(0, 0.62, 0.46, -8, 188), 0.075, 'plastic_charcoal')
    for sx in (-1, 1):
        cyl(f'cup{sx}', 0.25, 0.2, (sx * 0.47, 0, 0.45), 'role_support', verts=40, bevel=0.07, segments=5, rot=(0, math.pi / 2, 0))
        cyl(f'pad{sx}', 0.2, 0.12, (sx * 0.34, 0, 0.45), 'plastic_charcoal', verts=40, bevel=0.04, segments=4, rot=(0, math.pi / 2, 0))
    _tube('boom', [(-0.5, -0.05 - 0.36 * t, 0.36 - 0.34 * math.sin(t * math.pi / 2)) if t < 0.5 else
                   (-0.5 + 0.5 * (t - 0.5) * 2, -0.23 - 0.24 * (t - 0.5) * 2, 0.36 - 0.34 * math.sin(t * math.pi / 2)) for t in (i / 20 for i in range(21))],
          0.04, 'plastic_charcoal')
    uvsphere('mic', 0.12, (0.03, -0.47, 0.03), 'role_marketer', seg=28, rings=18, scale=(1.25, 1, 1))


def cat_crm():
    _slab('behind', _round(1.16, 0.8, 0.1, 0.12, 0.56), 0.12, 0.16, 'role_support', bevel=0.045)
    _slab('card', _round(1.22, 0.86, 0.1, 0, 0.43), 0.14, 0.0, 'paper', bevel=0.05)
    _slab('stripe', _round(1.22, 0.2, 0.08, 0, 0.77), 0.17, 0.0, 'role_sales', bevel=0.05)
    uvsphere('head', 0.13, (-0.32, -0.08, 0.47), 'skin_2', seg=28, rings=18, scale=(1, 0.6, 1))
    uvsphere('hair', 0.137, (-0.32, -0.068, 0.5), 'wood_walnut', seg=28, rings=18, scale=(1, 0.6, 0.9))
    uvsphere('chest', 0.19, (-0.32, -0.07, 0.2), 'role_engineer', seg=28, rings=18, scale=(1, 0.45, 0.72))
    for i, w in enumerate((0.44, 0.44, 0.28)):
        _bar(f'line{i}', w, 0.02 + w / 2, 0.53 - i * 0.15, -0.08, 'plastic_grey')


def _wedge(name, cx, cz, r, a0, a1, material, depth=0.3):
    _slab(name, [(cx, cz)] + [(x, z) for x, _, z in _arc(cx, cz, r, a0, a1)], depth, 0, material, bevel=0.045)


def cat_analytics():
    _wedge('big', 0, 0.6, 0.6, 92, 268, 'role_engineer')
    _wedge('mid', 0.02, 0.58, 0.6, 270, 358, 'role_support')
    _wedge('out', 0.1, 0.7, 0.6, 2, 88, 'role_marketer', depth=0.36)


def cat_design():
    blob = [(0.68 * math.cos(t) * (1 + 0.07 * math.cos(2 * t + 0.6)), 0.55 + 0.52 * math.sin(t) * (1 + 0.06 * math.sin(3 * t)))
            for t in (2 * math.pi * i / 56 for i in range(56))]
    _slab('palette', blob, 0.13, 0.0, 'wood_light', bevel=0.05)
    cyl('hole', 0.105, 0.05, (0.34, -0.055, 0.36), 'wood_walnut', verts=32, bevel=0.015, rot=FRONT)
    for i, c in enumerate(('role_support', 'role_engineer', 'role_sales', 'role_designer', 'role_marketer')):
        a = math.radians(232 - i * 46)
        uvsphere(f'dab{i}', 0.125, (math.cos(a) * 0.45, -0.07, 0.56 + math.sin(a) * 0.32), c, seg=28, rings=16, scale=(1, 0.5, 1))
    lean = math.radians(38)
    s, c = math.sin(lean), math.cos(lean)
    at = lambda d: (0.2 + s * d, -0.24, 0.5 + c * d)
    cyl('handle', 0.05, 0.66, at(0.36), 'plastic_charcoal', verts=20, bevel=0.02, rot=(0, lean, 0))
    cyl('ferrule', 0.062, 0.14, at(0.0), 'metal_soft', verts=20, bevel=0.015, rot=(0, lean, 0))
    uvsphere('bristle', 0.085, at(-0.15), 'led_red', seg=24, rings=16, scale=(0.9, 0.9, 1.55)).rotation_euler = (0, lean, 0)


def cat_devtools():
    _slab('window', _round(1.3, 1.0, 0.1, 0, 0.5), 0.2, 0.0, 'plastic_charcoal', bevel=0.05)
    _slab('bar', _round(1.3, 0.22, 0.09, 0, 0.89), 0.23, 0.0, 'metal_soft', bevel=0.05)
    for i, c in enumerate(('led_red', 'led_amber', 'role_support')):
        uvsphere(f'dot{i}', 0.05, (-0.5 + i * 0.15, -0.12, 0.89), c, seg=20, rings=12, scale=(1, 0.5, 1))
    _tube('prompt', [(-0.4, -0.12, 0.6), (-0.16, -0.12, 0.4), (-0.4, -0.12, 0.2)], 0.055, 'screen_green')
    _tube('cursor', [(0.04, -0.12, 0.2), (0.36, -0.12, 0.2)], 0.055, 'screen_green')


def cat_hr():
    _person('a', -0.36, 0.0, 'role_engineer', 'skin_1', 'wood_walnut', bun=True)
    _person('b', 0.36, 0.0, 'role_support', 'skin_4', 'ink')
    _heart('heart', 0.0, 0.3, 0.24, -0.36, 'role_designer')


def cat_recruiting():
    _person('a', 0, 0.1, 'role_marketer', 'skin_2', 'wood_walnut')
    cyl('lens', 0.36, 0.03, (0.02, -0.36, 0.76), 'glass_clear',verts=48, bevel=0, rot=FRONT)
    torus('rim', 0.38, 0.065, (0.02, -0.36, 0.76), 'plastic_charcoal', rot=FRONT, major_seg=56, minor_seg=16)
    _tube('neck', [(0.3, -0.36, 0.48), (0.38, -0.36, 0.4)], 0.05, 'metal_soft')
    _tube('handle', [(0.4, -0.36, 0.38), (0.66, -0.36, 0.12)], 0.085, 'led_red')


def cat_accounting():
    _slab('shell', _round(1.0, 1.3, 0.16, 0, 0.58), 0.22, 0.05, 'fabric_navy', bevel=0.06)
    _slab('body', _round(0.84, 1.14, 0.1, 0, 0.58), 0.12, -0.05, 'paper', bevel=0.03)
    _slab('screen', _round(0.66, 0.26, 0.05, 0, 0.92), 0.06, -0.115, 'role_support', bevel=0.02)
    for r in range(3):
        for c in range(3):
            color = 'role_marketer' if c == 2 and r < 2 else 'role_engineer' if c == 2 else 'plastic_grey'
            _slab(f'key{r}{c}', _round(0.18, 0.16, 0.05, -0.24 + c * 0.24, 0.64 - r * 0.21), 0.1, -0.13, color, bevel=0.03)


def cat_video():
    _slab('slate', _round(1.24, 0.78, 0.08, 0, 0.39), 0.2, 0.0, 'plastic_charcoal', bevel=0.045)
    _slab('play', [(-0.14, 0.18), (0.2, 0.39), (-0.14, 0.6)], 0.09, -0.11, 'role_marketer', bevel=0.03)

    def stick(p, x, z, lean):
        s, c = math.sin(math.radians(lean)), math.cos(math.radians(lean))
        put = lambda u, v: (x + u * c - v * s, z + u * s + v * c)
        _slab(f'{p}bar', [put(u, v) for u, v in ((0, 0), (1.24, 0), (1.24, 0.2), (0, 0.2))], 0.2, 0, 'plastic_charcoal', bevel=0.03)
        for i in range(4):
            u = 0.08 + i * 0.3
            _slab(f'{p}stripe{i}', [put(*q) for q in ((u, 0.005), (u + 0.15, 0.005), (u + 0.22, 0.195), (u + 0.07, 0.195))], 0.225, 0, 'paper', bevel=0.012, segments=2)
    stick('low', -0.62, 0.8, 0)
    stick('top', -0.62, 1.03, 16)


def cat_legal():
    cyl('block', 0.42, 0.16, (-0.12, -0.1, 0.08), 'wood_walnut', verts=48, bevel=0.05, segments=4)
    cyl('ring', 0.33, 0.05, (-0.12, -0.1, 0.17), 'wood_dark', verts=48, bevel=0.02)
    lean = math.radians(62)
    s, c = math.sin(lean), math.cos(lean)
    # The head lies across the handle, both in the plane that faces the viewer.
    at = lambda along, up: (-0.12 + along * s - up * c, -0.1, 0.62 + along * c + up * s)
    head = (0, lean - math.pi / 2, 0)
    cyl('head', 0.235, 0.52, at(0, 0), 'wood_dark', verts=40, bevel=0.04, segments=4, rot=head)
    for sx in (-1, 1):
        cyl(f'face{sx}', 0.275, 0.13, at(0, sx * 0.28), 'wood_dark', verts=40, bevel=0.045, segments=4, rot=head)
        cyl(f'band{sx}', 0.25, 0.06, at(0, sx * 0.17), 'gold', verts=40, bevel=0.015, rot=head)
    _tube('handle', [at(0.2, 0), at(0.98, 0)], 0.075, 'wood_honey')
    uvsphere('knob', 0.11, at(1.0, 0), 'gold', seg=28, rings=18)


def cat_security():
    def shield(k):
        half = [(0, 1.16), (0.24, 1.07), (0.5, 1.03), (0.5, 0.62), (0.44, 0.38), (0.28, 0.15), (0, -0.04)]
        both = half + [(-x, z) for x, z in half[-2:0:-1]]
        return [(x * k, 0.58 + (z - 0.58) * k) for x, z in both]
    _slab('rim', shield(1.12), 0.2, 0.0, 'gold', bevel=0.06)
    _slab('face', shield(0.9), 0.16, -0.07, 'role_engineer', bevel=0.05)
    _tube('shackle', _arc(0, 0.68, 0.14, 0, 180, y=-0.18), 0.045, 'metal_soft')
    _slab('lock', _round(0.44, 0.36, 0.08, 0, 0.51), 0.14, -0.2, 'paper', bevel=0.045)
    cyl('hole', 0.055, 0.03, (0, -0.275, 0.55), 'ink', verts=24, bevel=0.008, rot=FRONT)
    box('slot', (0.05, 0.03, 0.13), (0, -0.275, 0.48), 'ink', bevel=0.01)


# Research

def research_eval_harness():
    # Solid all through: see-through glass loses its edge on a pale card.
    lathe('liquid', [(0.001, 0.0), (0.45, 0.0), (0.53, 0.06), (0.53, 0.15), (0.335, 0.55), (0.001, 0.55)], (0, 0, 0), 'role_support', steps=56)
    lathe('glass', [(0.001, 0.55), (0.335, 0.55), (0.19, 0.84), (0.17, 0.92), (0.17, 1.1), (0.001, 1.1)], (0, 0, 0), 'water', steps=56)
    torus('lip', 0.18, 0.055, (0, 0, 1.1), 'screen_blue', major_seg=40, minor_seg=12)
    cyl('cork', 0.15, 0.2, (0, 0, 1.17), 'wood_dark', verts=32, bevel=0.04, r2=0.17)
    for i, (x, y, z, r) in enumerate(((0.12, -0.36, 0.33, 0.085), (0.36, -0.29, 0.2, 0.06), (0.25, -0.2, 0.48, 0.055))):
        uvsphere(f'bubble{i}', r, (x, y, z), 'paper', seg=20, rings=12)


def _robot(x, y):
    """The office robot's head and shoulders."""
    lathe('body', [(0.001, 0.2), (0.24, 0.2), (0.29, 0.34), (0.22, 0.5), (0.001, 0.52)], (x, y, 0), 'paper', steps=40)
    box('head', (0.62, 0.46, 0.46), (x, y, 0.76), 'paper', bevel=0.13, segments=6)
    box('face', (0.48, 0.06, 0.29), (x, y - 0.225, 0.76), 'plastic_charcoal', bevel=0.028, segments=4)
    for sx in (-1, 1):
        box(f'eye{sx}', (0.08, 0.03, 0.14), (x + sx * 0.11, y - 0.26, 0.77), 'screen_cyan', bevel=0.012, segments=3)
        cyl(f'ear{sx}', 0.1, 0.07, (x + sx * 0.335, y, 0.76), 'role_support', verts=28, bevel=0.025, rot=(0, math.pi / 2, 0))
    _tube('mast', [(x, y, 1.0), (x, y, 1.13)], 0.025, 'plastic_charcoal')
    uvsphere('tip', 0.065, (x, y, 1.18), 'role_support', seg=20, rings=12)


def research_agent_sandbox():
    for x, y, w, d in ((0, -0.4, 1.0, 0.13), (0, 0.4, 1.0, 0.13), (-0.435, 0, 0.13, 0.8), (0.435, 0, 0.13, 0.8)):
        box(f'side{x}{y}', (w, d, 0.24), (x, y, 0.12), 'wood_dark', bevel=0.045, segments=4)
    box('sand', (0.82, 0.76, 0.16), (0, 0, 0.1), 'rug_mustard', bevel=0.02)
    lathe('mound', [(0.001, 0.16), (0.4, 0.16), (0.3, 0.24), (0.001, 0.3)], (0.04, 0.02, 0.02), 'screen_amber', steps=40)
    _robot(0.04, 0.05)


def research_observability():
    for a in (270, 30, 150):
        t = math.radians(a)
        _tube(f'leg{a}', [(0.04 * math.cos(t), 0.04 * math.sin(t), 0.62), (0.36 * math.cos(t), 0.36 * math.sin(t), 0.05)], 0.055, 'wood_dark')
    uvsphere('mount', 0.14, (0, 0, 0.64), 'plastic_charcoal', seg=28, rings=18)
    up = math.radians(28)
    turn = (0, math.pi / 2 - up, 0)
    at = lambda d: (d * math.cos(up), 0, 0.84 + d * math.sin(up))
    cyl('eyepiece', 0.12, 0.2, at(-0.62), 'plastic_charcoal', verts=36, bevel=0.035, segments=4, rot=turn)
    cyl('rear', 0.165, 0.46, at(-0.34), 'role_sales', verts=40, bevel=0.035, segments=4, rot=turn)
    cyl('front', 0.225, 0.6, at(0.16), 'role_sales', verts=40, bevel=0.035, segments=4, rot=turn)
    for d, r in ((-0.13, 0.25), (0.48, 0.285)):
        cyl(f'band{d}', r, 0.13, at(d), 'gold', verts=40, bevel=0.035, segments=4, rot=turn)
    cyl('lens', 0.215, 0.03, at(0.548), 'screen_blue', verts=40, bevel=0.01, rot=turn)


def _turning(name, a0, a1, material):
    """Part of a ring with an arrowhead at its end, clockwise."""
    r, w, z = 0.56, 0.1, 0.62
    out = [(x, q) for x, _, q in _arc(0, z, r + w, a0, a1)] + [(x, q) for x, _, q in _arc(0, z, r - w, a1, a0)]
    _slab(name, out, 0.2, 0, material, bevel=0.05)
    t = math.radians(a1)
    along, away = (math.sin(t), -math.cos(t)), (math.cos(t), math.sin(t))
    put = lambda u, v: (away[0] * (r + u) + along[0] * v, z + away[1] * (r + u) + along[1] * v)
    _slab(f'{name}head', [put(-0.25, -0.02), put(0.25, -0.02), put(0, 0.34)], 0.22, 0, material, bevel=0.045)


def research_ci_cd():
    _turning('over', 168, 34, 'role_engineer')
    _turning('under', -12, -146, 'role_support')
    teeth, pts = 8, []
    for i in range(teeth):
        for off, r in ((-0.3, 0.2), (-0.2, 0.29), (0.2, 0.29), (0.3, 0.2)):
            t = 2 * math.pi * (i + off) / teeth
            pts.append((r * math.cos(t), 0.62 + r * math.sin(t)))
    _slab('gear', pts, 0.22, 0, 'role_marketer', bevel=0.03)
    cyl('hub', 0.085, 0.06, (0, -0.1, 0.62), 'plastic_charcoal', verts=28, bevel=0.015, rot=FRONT)


def _knob(cx, cz, r, a, out):
    """The round head of a puzzle piece's tab, as outline points. a is the way it points from the edge, in
    degrees; out is 1 for a tab and -1 for the socket that takes one."""
    span = 140 if out == 1 else -140
    return [(cx + r * math.cos(math.radians(a - span + 2 * span * i / 16)), cz + r * math.sin(math.radians(a - span + 2 * span * i / 16))) for i in range(17)]


def research_design_system():
    r, s = 0.125, 0.33
    # Left piece: a tab on its right side and one on top.
    left = [(-s, -s), (s, -s)] + _knob(s + 0.09, 0, r, 0, 1) + [(s, s)] + _knob(0, s + 0.09, r, 90, 1) + [(-s, s)]
    _slab('left', [(x - 0.36, z + 0.42) for x, z in left], 0.24, 0, 'role_sales', bevel=0.035)
    # Right piece: a socket where that tab goes, slid a little apart, and a tab on top.
    k = r + 0.012
    right = [(-s, -s), (s, -s), (s, s)] + _knob(0, s + 0.09, r, 90, 1) + [(-s, s)] + _knob(-s + 0.09, 0, k, 0, -1)
    _slab('right', [(x + 0.42, z + 0.42) for x, z in right], 0.24, 0, 'role_marketer', bevel=0.03)


def research_docs_culture():
    z = 0.0
    for i, (c, w, turn) in enumerate((('fabric_teal', 1.12, -5), ('role_marketer', 0.98, 7), ('role_engineer', 1.06, -3))):
        a = (0, 0, math.radians(turn))
        for dz in (0.035, 0.225):
            box(f'cover{i}{dz}', (w, 0.78, 0.07), (0, 0, z + dz), c, bevel=0.025, segments=4, rot=a)
        s, k = math.sin(a[2]), math.cos(a[2])
        spine = -w / 2 + 0.035
        box(f'spine{i}', (0.07, 0.78, 0.26), (spine * k, spine * s, z + 0.13), c, bevel=0.03, segments=4, rot=a)
        box(f'pages{i}', (w - 0.1, 0.7, 0.13), (0, 0, z + 0.13), 'paper', bevel=0.01, rot=a)
        z += 0.265
    box('mark', (0.13, 0.05, 0.3), (0.2, -0.38, 0.55), 'role_designer', bevel=0.015, segments=3)


def research_onboarding_kit():
    fold, w, d = 0.14, 0.4, 0.96
    for i, c in enumerate(('role_support', 'paper', 'role_support')):
        lean = math.atan2(fold, w) * (1 if i % 2 else -1)
        box(f'fold{i}', (math.hypot(w, fold) + 0.012, d, 0.08), (-0.4 + i * w, 0, 0.12), c, bevel=0.025, segments=3, rot=(0, lean, 0))
    height = lambda x: 0.165 + fold * (0.5 - abs(((x + 0.6) / w) % 2 - 1))
    for i, (x, y) in enumerate(((-0.5, -0.34), (-0.3, -0.3), (-0.1, -0.24), (0.07, -0.12))):
        uvsphere(f'step{i}', 0.065, (x, y, height(x)), 'role_marketer', seg=20, rings=12, scale=(1, 1, 0.6))
    pin = [(0.001, 0.0), (0.03, 0.05), (0.15, 0.32), (0.25, 0.52), (0.28, 0.68), (0.25, 0.83), (0.14, 0.93), (0.001, 0.96)]
    lathe('pin', pin, (0.12, 0.1, 0.12), 'led_red', steps=48)
    uvsphere('dot', 0.12, (0.12 + 0.095, 0.1 - 0.165, 0.84), 'paper', seg=24, rings=16)


def research_red_team_suite():
    for sx in (-1, 1):
        _tube(f'leg{sx}', [(sx * 0.2, 0.08, 0.5), (sx * 0.42, 0.12, 0.05)], 0.055, 'wood_dark')
    for i, (r, c) in enumerate(((0.6, 'led_red'), (0.45, 'paper'), (0.3, 'led_red'), (0.14, 'paper'))):
        cyl(f'ring{i}', r, 0.16 + i * 0.04, (0, 0, 0.72), c, verts=64, bevel=0.03, segments=4, rot=FRONT)
    # The dart leans up and to the right, out of the middle.
    d = (0.86, -0.42, 0.62)
    n = math.sqrt(sum(v * v for v in d))
    at = lambda t: (d[0] / n * t, -0.14 + d[1] / n * t, 0.72 + d[2] / n * t)
    _tube('shaft', [at(0), at(0.5)], 0.04, 'plastic_charcoal')
    _tube('grip', [at(0.18), at(0.4)], 0.07, 'role_engineer')
    # Two pairs of feathers, across the dart: one level, one upright.
    level = (0.44, 0.9, 0.0)
    upright = (-0.49, 0.24, 0.84)
    for i, side in enumerate((level, upright)):
        for s in (-1, 1):
            q = at(0.68)
            _tube(f'feather{i}{s}', [at(0.5), tuple(q[k] + s * side[k] * 0.13 for k in range(3))], 0.055, 'role_marketer')


def research_squish():
    box('base', (1.0, 0.66, 0.16), (0, 0, 0.08), 'plastic_charcoal', bevel=0.05, segments=4)
    for sx in (-1, 1):
        cyl(f'post{sx}', 0.06, 0.94, (sx * 0.4, 0, 0.58), 'metal_soft', verts=28, bevel=0.02)
    box('beam', (1.0, 0.36, 0.17), (0, 0, 1.06), 'plastic_charcoal', bevel=0.05, segments=4)
    uvsphere('soft', 0.34, (0, 0, 0.34), 'role_designer', seg=48, rings=28, scale=(1.08, 1.08, 0.58))
    box('plate', (0.7, 0.54, 0.12), (0, 0, 0.56), 'role_marketer', bevel=0.045, segments=4)
    cyl('screw', 0.08, 0.76, (0, 0, 0.96), 'metal_soft', verts=28, bevel=0.02)
    _tube('bar', [(-0.28, 0, 1.36), (0.28, 0, 1.36)], 0.055, 'led_red')
    uvsphere('boss', 0.11, (0, 0, 1.36), 'metal_soft', seg=24, rings=16)


# Training

def train_workshop():
    _tube('driver', [(-0.24, 0.06, 0.5), (-0.36, 0.06, 0.98)], 0.035, 'metal_soft')
    _tube('grip', [(-0.38, 0.06, 1.0), (-0.44, 0.06, 1.24)], 0.085, 'role_marketer')
    _tube('shaft', [(0.2, 0.06, 0.4), (0.33, 0.06, 1.0)], 0.055, 'wood_honey')
    box('hammer', (0.46, 0.2, 0.2), (0.345, 0.06, 1.1), 'metal_dark', bevel=0.05, segments=4, rot=(0, math.radians(12), 0))
    box('box', (1.16, 0.6, 0.42), (0, 0, 0.21), 'led_red', bevel=0.06, segments=4)
    box('rim', (1.22, 0.66, 0.12), (0, 0, 0.44), 'led_red', bevel=0.045, segments=4)
    box('latch', (0.24, 0.08, 0.2), (0, -0.33, 0.37), 'metal_soft', bevel=0.03, segments=3)
    _tube('handle', [(x, -0.12, z) for x, _, z in _arc(0, 0.48, 0.2, 0, 180)], 0.05, 'plastic_charcoal')


def train_conference():
    # A hand microphone leaning to the right, so it fills the frame both ways.
    lean = math.radians(42)
    at = lambda d: (d * math.sin(lean), 0, d * math.cos(lean))
    turn = (0, lean, 0)
    cyl('grip', 0.15, 0.86, at(0.43), 'role_sales', verts=48, bevel=0.05, segments=4, r2=0.24, rot=turn)
    cyl('collar', 0.31, 0.15, at(0.9), 'role_marketer', verts=48, bevel=0.05, segments=4, rot=turn)
    uvsphere('head', 0.38, at(1.2), 'metal_soft', seg=48, rings=28)
    for i, d in enumerate((-0.05, 0.1, 0.23)):
        torus(f'mesh{i}', math.sqrt(0.38 ** 2 - d * d), 0.022, at(1.2 + d), 'plastic_grey', rot=turn, major_seg=56, minor_seg=8)
    uvsphere('switch', 0.065, (at(0.5)[0], -0.19, at(0.5)[2]), 'paper', seg=20, rings=12, scale=(1, 0.6, 1))


def train_course():
    lathe('cap', [(0.001, 0.0), (0.4, 0.0), (0.43, 0.05), (0.42, 0.42), (0.001, 0.42)], (0, 0, 0), 'fabric_navy', steps=48)
    box('board', (1.08, 1.08, 0.11), (0, 0, 0.46), 'role_engineer', bevel=0.04, segments=4)
    cyl('button', 0.08, 0.06, (0, 0, 0.53), 'gold', verts=28, bevel=0.025)
    _tube('cord', [(0, 0, 0.55), (0.3, -0.3, 0.55), (0.5, -0.5, 0.545), (0.565, -0.565, 0.48), (0.57, -0.57, 0.24)], 0.035, 'gold')
    lathe('tassel', [(0.001, -0.02), (0.11, -0.02), (0.1, 0.06), (0.06, 0.24), (0.001, 0.27)], (0.57, -0.57, 0.0), 'gold', steps=28)


# Product sizes

def _icing(p, r, z, material='paper', drips=9):
    """Icing over a round layer: a puffy top with drips down the side."""
    lathe(f'{p}top', [(0.001, z - 0.02), (r + 0.03, z - 0.02), (r + 0.05, z + 0.02), (r + 0.02, z + 0.07), (r - 0.05, z + 0.09), (0.001, z + 0.09)], (0, 0, 0), material, steps=56)
    for i in range(drips):
        a = 2 * math.pi * (i + 0.35) / drips
        x, y, low = math.cos(a) * r, math.sin(a) * r, 0.08 + 0.05 * (i % 3)
        _tube(f'{p}drip{i}', [(x, y, z), (x, y, z - low)], 0.055, material)


def size_small():
    n, cup = 14, []
    for i in range(n * 2):
        cup.append((2 * math.pi * i / (n * 2), 0.025 if i % 2 else 0))
    me = bpy.data.meshes.new('cup')
    bm = bmesh.new()
    low = [bm.verts.new(((0.29 + e) * math.cos(a), (0.29 + e) * math.sin(a), 0)) for a, e in cup]
    top = [bm.verts.new(((0.42 + e) * math.cos(a), (0.42 + e) * math.sin(a), 0.46)) for a, e in cup]
    for i in range(len(cup)):
        j = (i + 1) % len(cup)
        bm.faces.new((low[i], low[j], top[j], top[i]))
    bm.faces.new(low[::-1])
    bm.faces.new(top)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('cup', me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat('role_designer'))
    soften(o, 0.012, 2, angle=12)
    for i, (r, z) in enumerate(((0.36, 0.53), (0.27, 0.71), (0.16, 0.87))):
        torus(f'swirl{i}', r * 0.72, r * 0.46, (0, 0, z), 'paper', major_seg=48, minor_seg=18)
        uvsphere(f'fill{i}', r * 0.8, (0, 0, z), 'paper', seg=28, rings=16, scale=(1, 1, 0.5))
    uvsphere('cherry', 0.12, (0, 0, 1.03), 'led_red', seg=28, rings=18)
    for i, c in enumerate(('role_engineer', 'role_marketer', 'role_support', 'role_sales', 'role_engineer')):
        a = math.radians(-115 + i * 38)
        z = 0.56 if i % 2 else 0.74
        r = 0.42 if i % 2 else 0.31
        uvsphere(f'bead{i}', 0.042, (math.cos(a) * r, math.sin(a) * r, z), c, seg=16, rings=10)


def size_medium():
    cyl('plate', 0.72, 0.07, (0, 0, 0.035), 'plastic_grey', verts=64, bevel=0.03, segments=4)
    cyl('low', 0.56, 0.4, (0, 0, 0.27), 'role_designer', verts=64, bevel=0.04, segments=4)
    _icing('low', 0.56, 0.45, drips=11)
    cyl('high', 0.36, 0.34, (0, 0, 0.7), 'role_designer', verts=64, bevel=0.04, segments=4)
    _icing('high', 0.36, 0.84, drips=8)
    for i, (x, y, c) in enumerate(((-0.17, 0.02, 'role_engineer'), (0.02, -0.1, 'role_marketer'), (0.16, 0.08, 'role_support'))):
        _tube(f'candle{i}', [(x, y, 0.92), (x, y, 1.14)], 0.045, c)
        lathe(f'flame{i}', [(0.001, 0), (0.045, 0.04), (0.04, 0.09), (0.001, 0.17)], (x, y, 1.18), 'flame_mid', steps=20)


def size_large():
    cyl('ground', 0.78, 0.1, (0, 0, 0.05), 'leaf_light', verts=64, bevel=0.04, segments=4)
    box('keep', (0.66, 0.6, 0.86), (0, 0.06, 0.52), 'paper', bevel=0.03, segments=3)
    for i in range(3):
        for sy in (-1, 1):
            box(f'tooth{i}{sy}', (0.14, 0.12, 0.14), (-0.24 + i * 0.24, 0.06 + sy * 0.24, 1.0), 'paper', bevel=0.025, segments=3)
    for sx in (-1, 1):
        for sy, h in ((-1, 0.78), (1, 1.12)):
            x, y = sx * 0.42, 0.06 + sy * 0.34
            cyl(f'tower{sx}{sy}', 0.19, h, (x, y, 0.08 + h / 2), 'laminate', verts=40, bevel=0.025, segments=3)
            lathe(f'roof{sx}{sy}', [(0.001, 0), (0.24, 0), (0.25, 0.03), (0.03, 0.4), (0.001, 0.42)], (x, y, 0.08 + h), 'role_sales', steps=40)
    _slab('door', _round(0.28, 0.5, 0.13, 0, 0.3), 0.08, -0.27, 'wood_walnut', bevel=0.02)
    _tube('mast', [(0.42, 0.4, 1.6), (0.42, 0.4, 1.86)], 0.025, 'plastic_charcoal')
    _slab('flag', [(0.43, 1.68), (0.43, 1.88), (0.7, 1.78)], 0.05, 0.4, 'role_marketer', bevel=0.015)


# Eras

def era_preinternet():
    box('case', (1.16, 0.9, 0.26), (0, 0.04, 0.13), 'wall_trim', bevel=0.05, segments=4)
    box('slot', (0.42, 0.04, 0.05), (0.26, -0.415, 0.16), 'plastic_charcoal', bevel=0.012)
    uvsphere('light', 0.035, (-0.42, -0.415, 0.14), 'led_green', seg=16, rings=10)
    cyl('neck', 0.26, 0.1, (0, 0.04, 0.3), 'baseboard', verts=36, bevel=0.02)
    box('tube', (0.76, 0.5, 0.62), (0, 0.24, 0.78), 'wall_trim', bevel=0.12, segments=5)
    box('monitor', (1.12, 0.5, 0.92), (0, -0.04, 0.8), 'wall_trim', bevel=0.09, segments=5)
    _slab('screen', _round(0.86, 0.64, 0.12, 0, 0.83), 0.08, -0.28, 'screen_bg', bevel=0.03)
    _tube('prompt', [(-0.28, -0.33, 0.98), (-0.12, -0.33, 0.86), (-0.28, -0.33, 0.74)], 0.045, 'screen_green')
    _tube('cursor', [(0.02, -0.33, 0.72), (0.2, -0.33, 0.72)], 0.045, 'screen_green')


def era_dotcom():
    uvsphere('ball', 0.6, (0, 0, 0.62), 'role_engineer', seg=64, rings=40)
    for i, z in enumerate((-0.3, 0, 0.3)):
        torus(f'parallel{i}', math.sqrt(0.36 - z * z), 0.028, (0, 0, 0.62 + z), 'paper', major_seg=72, minor_seg=10)
    for i, a in enumerate((5, 65, 125)):
        torus(f'meridian{i}', 0.6, 0.028, (0, 0, 0.62), 'paper', rot=(math.pi / 2, 0, math.radians(a)), major_seg=72, minor_seg=10)
    arrow = [(0, 0), (0, -0.7), (0.17, -0.55), (0.29, -0.82), (0.43, -0.75), (0.31, -0.49), (0.53, -0.49)]
    _slab('pointer', [(0.02 + x, 0.6 + z) for x, z in arrow], 0.14, -0.72, 'role_marketer', bevel=0.04)


def _star(cx, cz, out, inn, points, turn=90):
    """The outline of a star; turn is where its first point goes, in degrees."""
    pts = []
    for i in range(points * 2):
        a, r = math.radians(turn + 180 * i / points), inn if i % 2 else out
        pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return pts


def era_web2():
    _slab('window', _round(1.3, 1.02, 0.12, 0, 0.51), 0.2, 0.0, 'paper', bevel=0.05)
    _slab('bar', _round(1.3, 0.26, 0.1, 0, 0.89), 0.23, 0.0, 'role_engineer', bevel=0.05)
    for i, c in enumerate(('led_red', 'led_amber', 'role_support')):
        uvsphere(f'dot{i}', 0.052, (-0.5 + i * 0.15, -0.12, 0.89), c, seg=20, rings=12, scale=(1, 0.5, 1))
    _slab('photo', _round(0.36, 0.34, 0.05, -0.38, 0.52), 0.06, -0.1, 'role_support', bevel=0.02)
    for i, w in enumerate((0.42, 0.3)):
        _bar(f'line{i}', w, -0.08 + w / 2, 0.61 - i * 0.16, -0.1, 'plastic_grey')
    _bar('line2', 0.4, -0.36, 0.2, -0.1, 'plastic_grey')
    _slab('badge', _star(0.6, 0.12, 0.38, 0.31, 12), 0.14, -0.24, 'out_orange', bevel=0.03)
    _slab('star', _star(0.6, 0.11, 0.21, 0.1, 5), 0.08, -0.33, 'paper', bevel=0.02)


def era_classic():
    lathe('mug', [(0.001, 0.0), (0.38, 0.0), (0.44, 0.05), (0.46, 0.14), (0.46, 0.82), (0.43, 0.86), (0.39, 0.82), (0.38, 0.72), (0.001, 0.72)], (0, 0, 0), 'fabric_terracotta', steps=64)
    cyl('coffee', 0.385, 0.03, (0, 0, 0.75), 'coffee', verts=56, bevel=0.01)
    _tube('handle', [(0.42 + x, 0, z) for x, _, z in _arc(0, 0.43, 0.25, -80, 80)], 0.07, 'fabric_terracotta')
    # The cloud lies on the side that faces the viewer.
    side = math.radians(-66)
    for i, (along, z, r) in enumerate(((-0.24, 0.36, 0.15), (0.24, 0.36, 0.16), (0.08, 0.49, 0.21), (-0.11, 0.45, 0.18), (0, 0.32, 0.15))):
        a = side + along / 0.46
        o = uvsphere(f'cloud{i}', r, (0.45 * math.cos(a), 0.45 * math.sin(a), z), 'paper', seg=28, rings=18, scale=(0.4, 1, 1))
        o.rotation_euler = (0, 0, a)
    for i, x in enumerate((-0.16, 0.16)):
        _tube(f'steam{i}', [(x + 0.06 * math.sin(t / 14 * 2 * math.pi), 0, 0.98 + t * 0.026) for t in range(15)], 0.062, 'plastic_grey')


def era_chatgbt():
    _slab('bubble', _round(1.36, 0.94, 0.3, 0, 0.72, n=10), 0.26, 0.0, 'role_engineer', bevel=0.08)
    _slab('tail', [(-0.46, 0.36), (-0.52, -0.02), (-0.08, 0.32)], 0.2, 0.0, 'role_engineer', bevel=0.05)
    for i in range(3):
        uvsphere(f'dot{i}', 0.105, (-0.34 + i * 0.32, -0.13, 0.7), 'paper', seg=28, rings=18, scale=(1, 0.6, 1))
    _slab('spark', _star(0.6, 1.16, 0.36, 0.11, 4), 0.16, -0.16, 'role_marketer', bevel=0.035)


def era_agents():
    _robot(0, 0)
    cyl('foot', 0.42, 0.1, (0, 0, 0.17), 'plastic_charcoal', verts=56, bevel=0.035, segments=4)
    cyl('band', 0.35, 0.07, (0, 0, 0.25), 'role_support', verts=56, bevel=0.025)


def _fish(p, x, z, s, material, fin):
    """A toy fish swimming to the right."""
    uvsphere(f'{p}body', 0.5, (x, 0, z), material, seg=48, rings=30, scale=(1.08 * s, 0.78 * s, 1.0 * s))
    _slab(f'{p}tail', [(x + q[0] * s, z + q[1] * s) for q in ((-0.4, 0.0), (-0.8, 0.42), (-0.7, 0.0), (-0.8, -0.42))], 0.18 * s, 0, fin, bevel=0.05 * s)
    _slab(f'{p}top', [(x + q[0] * s, z + q[1] * s) for q in ((-0.32, 0.36), (-0.34, 0.74), (0.1, 0.64), (0.2, 0.42))], 0.14 * s, 0, fin, bevel=0.04 * s)
    uvsphere(f'{p}side', 0.17 * s, (x - 0.14 * s, -0.39 * s, z - 0.16 * s), fin, seg=24, rings=16, scale=(1.3, 0.35, 0.8))


def era_consolidation():
    _fish('big', -0.2, 0.62, 1.15, 'role_sales', 'fabric_plum')
    torus('lips', 0.32, 0.085, (0.3, 0, 0.58), 'role_designer', rot=(0, math.pi / 2, 0), major_seg=48, minor_seg=16)
    cyl('throat', 0.31, 0.05, (0.3, 0, 0.58), 'ink', verts=40, bevel=0.01, rot=(0, math.pi / 2, 0))
    uvsphere('white', 0.15, (-0.02, -0.36, 0.92), 'paper', seg=28, rings=18, scale=(1, 0.6, 1))
    uvsphere('pupil', 0.078, (0.03, -0.44, 0.925), 'eye', seg=20, rings=14, scale=(1, 0.6, 1))
    _fish('small', 0.68, 0.56, 0.52, 'role_marketer', 'out_orange')
    uvsphere('white2', 0.085, (0.81, -0.17, 0.65), 'paper', seg=24, rings=16, scale=(1, 0.6, 1))
    uvsphere('pupil2', 0.045, (0.83, -0.214, 0.655), 'eye', seg=16, rings=12, scale=(1, 0.6, 1))


def _cliff(name, low, high, material, bevel=0.03):
    """A band of rock between two (radius, height) rims, with the same uneven outline at every height."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rims = []
    for r, z in (low, high):
        turns = [2 * math.pi * i / 96 for i in range(96)]
        wide = [r * (1 + 0.07 * math.sin(5 * t + 0.7) + 0.045 * math.sin(8 * t)) for t in turns]
        rims.append([bm.verts.new((1.1 * w * math.cos(t), 0.92 * w * math.sin(t), z)) for w, t in zip(wide, turns)])
    bm.faces.new(rims[0][::-1])
    bm.faces.new(rims[1])
    for i in range(96):
        j = (i + 1) % 96
        bm.faces.new((rims[0][i], rims[0][j], rims[1][j], rims[1][i]))
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(material))
    return soften(o, bevel, 3, angle=50)


def era_plateau():
    _cliff('foot', (0.78, 0.0), (0.64, 0.24), 'fabric_terracotta')
    _cliff('cliff', (0.6, 0.2), (0.53, 0.86), 'out_orange')
    _cliff('band', (0.592, 0.46), (0.578, 0.6), 'gold', bevel=0.015)
    _cliff('grass', (0.575, 0.84), (0.575, 0.99), 'leaf', bevel=0.05)
    _tube('mast', [(0.0, 0, 0.96), (0.0, 0, 1.72)], 0.045, 'plastic_charcoal')
    _slab('flag', [(0.03, 1.28), (0.03, 1.7), (0.64, 1.49)], 0.09, 0, 'role_sales', bevel=0.025)


# Review outlets

def press_techcrunchy():
    # A biscuit in the shape of a microchip, with a bite out of its corner.
    bite = [(x, z) for at in ((0.55, 0.9, 0.19, 270, 177), (0.36, 1.1, 0.19, 270, 158)) for x, _, z in _arc(*at, n=8)]
    _slab('biscuit', [*bite, *_round(1.1, 1.1, 0.16, 0, 0.62)[7:]], 0.26, 0.0, 'wood_honey', bevel=0.04)
    for i, at in enumerate((-0.3, 0.0, 0.3)):
        box(f'left{i}', (0.2, 0.1, 0.13), (-0.6, 0, 0.62 + at), 'gold', bevel=0.035, segments=3)
        box(f'low{i}', (0.13, 0.1, 0.2), (at, 0, 0.02), 'gold', bevel=0.035, segments=3)
    box('right', (0.2, 0.1, 0.13), (0.6, 0, 0.32), 'gold', bevel=0.035, segments=3)
    box('top', (0.13, 0.1, 0.2), (-0.3, 0, 1.22), 'gold', bevel=0.035, segments=3)
    for i, (x, z, r) in enumerate(((-0.24, 0.88, 0.14), (0.1, 0.62, 0.14), (-0.27, 0.38, 0.13), (0.3, 0.32, 0.12))):
        uvsphere(f'choc{i}', r, (x, -0.12, z), 'coffee', seg=28, rings=18, scale=(1, 0.6, 1))
    for i, (x, z, r) in enumerate(((0.56, 1.1, 0.085), (0.66, 0.9, 0.055))):
        uvsphere(f'crumb{i}', r, (x, -0.02, z), 'wood_honey', seg=20, rings=14)


def press_vergence():
    # Two eyes that meet on the same small thing.
    for sx in (-1, 1):
        torus(f'rim{sx}', 0.4, 0.105, (sx * 0.47, 0, 0.72), 'led_red', rot=FRONT, major_seg=64, minor_seg=18).scale = (1, 1, 1.42)
        cyl(f'white{sx}', 0.4, 0.12, (sx * 0.47, 0, 0.72), 'paper', verts=64, bevel=0.02, rot=FRONT).scale = (1, 1, 1.42)
        cyl(f'iris{sx}', 0.2, 0.08, (sx * 0.35, -0.08, 0.6), 'role_support', verts=48, bevel=0.03, segments=4, rot=FRONT)
        cyl(f'pupil{sx}', 0.13, 0.06, (sx * 0.31, -0.13, 0.58), 'eye', verts=40, bevel=0.025, segments=4, rot=FRONT)
        uvsphere(f'shine{sx}', 0.045, (sx * 0.31 - 0.045, -0.16, 0.635), 'paper', seg=20, rings=14)
    uvsphere('bridge', 0.15, (0, -0.02, 0.74), 'led_red', seg=36, rings=24, scale=(1, 0.8, 1.7))


def press_hackerolds():
    # A computer old enough to have grown a moustache.
    box('monitor', (1.2, 0.6, 1.08), (0, 0.1, 0.62), 'wall_trim', bevel=0.13, segments=6)
    _slab('screen', _round(0.94, 0.7, 0.14, 0, 0.7), 0.08, -0.21, 'screen_bg', bevel=0.03)
    for sx in (-1, 1):
        _tube(f'eye{sx}', [(sx * 0.21, -0.27, 0.66), (sx * 0.21, -0.27, 0.8)], 0.075, 'screen_green')
        o = uvsphere(f'brow{sx}', 0.2, (sx * 0.24, -0.27, 1.0), 'paper', seg=32, rings=20, scale=(1.15, 0.5, 0.45))
        o.rotation_euler = (0, sx * math.radians(14), 0)
        o = uvsphere(f'tash{sx}', 0.24, (sx * 0.21, -0.32, 0.36), 'paper', seg=36, rings=24, scale=(1.15, 0.6, 0.62))
        o.rotation_euler = (0, sx * math.radians(24), 0)
        uvsphere(f'tip{sx}', 0.12, (sx * 0.47, -0.32, 0.23), 'paper', seg=28, rings=18, scale=(1.1, 0.7, 0.8))


def press_wiredish():
    # A cable that almost spells something, with one bent prong.
    line = [(-0.7, 1.12), (-0.66, 0.66), (-0.5, 0.18), (-0.26, 0.2), (-0.12, 0.6), (0.06, 0.62), (0.18, 0.2), (0.42, 0.16), (0.52, 0.42), (0.54, 0.74)]
    _tube('cable', _front(_smooth(line), 0), 0.14, 'role_support')
    _slab('plug', [(0.36, 0.66), (0.74, 0.66), (0.92, 0.84), (0.92, 1.14), (0.18, 1.14), (0.18, 0.84)], 0.44, 0, 'plastic_charcoal', bevel=0.07)
    _tube('prong', [(0.36, 0, 1.12), (0.36, 0, 1.46)], 0.08, 'metal_dark')
    _tube('bent', [(0.72, 0, 1.12), (0.72, 0, 1.28), (0.92, 0, 1.42)], 0.08, 'metal_dark')


def press_byteregister():
    # A cash register that rings up in ones and noughts.
    box('drawer', (1.2, 0.96, 0.3), (0, 0, 0.15), 'fabric_navy', bevel=0.06, segments=4)
    _slab('pull', _round(0.34, 0.1, 0.045, 0, 0.15), 0.07, -0.5, 'gold', bevel=0.025)
    body = _slab('body', [(-0.42, 0.28), (0.44, 0.28), (0.44, 0.98), (0.14, 0.98), (-0.42, 0.5)], 1.1, 0, 'role_engineer', bevel=0.06)
    body.rotation_euler = (0, 0, math.pi / 2)
    slope = math.atan2(0.48, 0.56)
    for r, t in enumerate((0.27, 0.68)):
        for c in range(4):
            cyl(f'key{r}{c}', 0.1, 0.12, (-0.36 + c * 0.24, -0.42 + 0.56 * t - 0.02, 0.5 + 0.48 * t + 0.03), 'role_marketer' if c == 3 else 'paper', verts=28, bevel=0.035, segments=4, rot=(slope, 0, 0))
    _slab('sign', _round(0.94, 0.46, 0.1, 0, 1.2), 0.3, 0.26, 'role_engineer', bevel=0.06)
    _slab('glass', _round(0.76, 0.3, 0.06, 0, 1.21), 0.05, 0.1, 'screen_bg', bevel=0.02)
    for x, digit in ((-0.2, 1), (0.02, 0), (0.24, 1)):
        if digit:
            _tube(f'one{x}', [(x, 0.06, 1.13), (x, 0.06, 1.29)], 0.036, 'screen_green')
        else:
            torus(f'nought{x}', 0.078, 0.034, (x, 0.06, 1.21), 'screen_green', rot=FRONT, major_seg=32, minor_seg=12).scale = (0.85, 1, 1.1)
    _tube('crank', [(0.56, 0.05, 0.62), (0.72, 0.05, 0.62), (0.72, -0.08, 0.96)], 0.045, 'metal_soft')
    uvsphere('knob', 0.095, (0.72, -0.09, 1.02), 'led_red', seg=28, rings=18)


def press_desktopreview():
    # A glossy monthly with a computer on its cover and a star for it.
    _slab('back', _round(1.16, 1.32, 0.05, 0.03, 0.66), 0.05, 0.09, 'out_orange', bevel=0.02)
    _slab('pages', _round(1.12, 1.26, 0.04, 0.02, 0.66), 0.12, 0.02, 'paper_sheet', bevel=0.015)
    _slab('cover', _round(1.16, 1.32, 0.05, 0, 0.66), 0.05, -0.06, 'out_orange', bevel=0.02)
    _slab('title', _round(0.92, 0.2, 0.06, 0, 1.13), 0.06, -0.09, 'role_marketer', bevel=0.02)
    _slab('case', _round(0.8, 0.6, 0.1, -0.06, 0.69), 0.14, -0.13, 'paper', bevel=0.045)
    _slab('screen', _round(0.6, 0.4, 0.07, -0.06, 0.71), 0.05, -0.21, 'screen_blue', bevel=0.018)
    _slab('foot', _round(0.84, 0.16, 0.06, -0.03, 0.31), 0.2, -0.14, 'paper', bevel=0.045)
    _slab('star', _star(0.56, 0.12, 0.36, 0.17, 5), 0.18, -0.26, 'role_marketer', bevel=0.04)


def press_sharewarecircular():
    # A disk that goes round and round.
    for i in range(2):
        a = 180 * i
        _tube(f'way{i}', _arc(0, 0.7, 0.76, a + 22, a + 150, y=0.04), 0.095, 'role_marketer')
        t = math.radians(a + 158)
        put = lambda u, v: ((0.76 + v) * math.cos(t) - u * math.sin(t), 0.7 + (0.76 + v) * math.sin(t) + u * math.cos(t))
        _slab(f'head{i}', [put(-0.1, -0.25), put(-0.1, 0.25), put(0.27, 0.0)], 0.2, 0.04, 'role_marketer', bevel=0.05)
    _slab('disk', [(-0.55, 0.13), (0.55, 0.13), (0.55, 1.12), (0.4, 1.27), (-0.55, 1.27)], 0.18, -0.22, 'role_sales', bevel=0.045)
    _slab('shutter', _round(0.54, 0.34, 0.05, 0.0, 1.09), 0.06, -0.32, 'metal_soft', bevel=0.02)
    _slab('label', _round(0.8, 0.56, 0.06, 0.0, 0.45), 0.05, -0.32, 'paper', bevel=0.02)
    _heart('heart', 0.0, 0.46, 0.23, -0.37, 'led_red')


# Product approaches

def _smooth(line, n=8):
    """A smooth curve through a line of flat points."""
    ends, pts = [line[0], *line, line[-1]], []
    for a, b, c, d in zip(ends, ends[1:], ends[2:], ends[3:]):
        for t in (i / n for i in range(n)):
            pts.append(tuple(0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3) for p, q, r, s in zip(a, b, c, d)))
    return [*pts, line[-1]]


def _front(line, y):
    return [(x, y, z) for x, z in line]


def angle_boxed():
    box('box', (0.96, 0.4, 1.3), (-0.12, 0.12, 0.65), 'role_engineer', bevel=0.045, segments=4)
    _slab('band', _round(0.94, 0.26, 0.03, -0.12, 0.24), 0.05, -0.08, 'role_marketer', bevel=0.02)
    _slab('panel', _round(0.7, 0.52, 0.07, -0.12, 0.88), 0.06, -0.09, 'paper', bevel=0.025)
    _slab('star', _star(-0.12, 0.87, 0.23, 0.11, 5), 0.07, -0.13, 'led_red', bevel=0.025)
    _slab('disk', [(0.08, 0.0), (0.76, 0.0), (0.76, 0.58), (0.66, 0.68), (0.08, 0.68)], 0.12, -0.34, 'plastic_charcoal', bevel=0.03)
    _slab('shutter', _round(0.32, 0.2, 0.03, 0.42, 0.56), 0.05, -0.41, 'metal_soft', bevel=0.015)
    _slab('label', _round(0.46, 0.28, 0.04, 0.42, 0.21), 0.05, -0.41, 'paper', bevel=0.015)


def angle_web():
    _slab('window', _round(1.4, 1.1, 0.12, 0, 0.55), 0.2, 0.0, 'paper', bevel=0.05)
    _slab('bar', _round(1.4, 0.28, 0.1, 0, 0.96), 0.23, 0.0, 'role_support', bevel=0.05)
    for i in range(3):
        uvsphere(f'dot{i}', 0.055, (-0.53 + i * 0.16, -0.12, 0.96), 'paper', seg=20, rings=12, scale=(1, 0.5, 1))
    _slab('name', _round(0.84, 0.18, 0.08, -0.1, 0.6), 0.06, -0.1, 'plastic_grey', bevel=0.025)
    _slab('key', _round(0.84, 0.2, 0.09, -0.1, 0.3), 0.08, -0.1, 'role_engineer', bevel=0.035)
    arrow = [(0, 0), (0, -0.7), (0.17, -0.55), (0.29, -0.82), (0.43, -0.75), (0.31, -0.49), (0.53, -0.49)]
    _slab('pointer', [(0.26 + x, 0.42 + z) for x, z in arrow], 0.16, -0.3, 'role_marketer', bevel=0.04)


def angle_mobile():
    _slab('phone', _round(0.86, 1.5, 0.17, 0, 0.75), 0.2, 0.0, 'plastic_charcoal', bevel=0.06)
    _slab('screen', _round(0.7, 1.32, 0.1, 0, 0.75), 0.05, -0.1, 'screen_blue', bevel=0.018)
    for i, c in enumerate(('role_marketer', 'role_designer', 'role_support', 'paper', 'led_red', 'role_sales')):
        _slab(f'app{i}', _round(0.24, 0.24, 0.07, -0.16 + (i % 2) * 0.32, 1.17 - (i // 2) * 0.33), 0.1, -0.14, c, bevel=0.035)
    _slab('home', _round(0.34, 0.09, 0.04, 0, 0.21), 0.06, -0.13, 'paper', bevel=0.025)


def angle_api():
    brace = _smooth([(-0.36, 1.2), (-0.52, 1.17), (-0.6, 1.02), (-0.6, 0.78), (-0.66, 0.65), (-0.8, 0.6), (-0.66, 0.55), (-0.6, 0.42), (-0.6, 0.18), (-0.52, 0.03), (-0.36, 0.0)])
    for sx in (-1, 1):
        _tube(f'brace{sx}', _front([(-sx * x, z) for x, z in brace], 0), 0.12, 'role_engineer')
    for i, c in enumerate(('role_marketer', 'led_red', 'role_support')):
        uvsphere(f'dot{i}', 0.125, (-0.3 + i * 0.3, 0, 0.6), c, seg=32, rings=20)


def angle_freemium():
    box('gift', (0.92, 0.92, 0.66), (0, 0, 0.33), 'role_designer', bevel=0.05, segments=4)
    box('lid', (1.04, 1.04, 0.22), (0, 0, 0.72), 'role_designer', bevel=0.05, segments=4)
    for i, size in enumerate(((0.2, 0.96, 0.66), (0.96, 0.2, 0.66))):
        box(f'ribbon{i}', size, (0, 0, 0.33), 'paper', bevel=0.02)
    for i, size in enumerate(((0.2, 1.08, 0.24), (1.08, 0.2, 0.24))):
        box(f'over{i}', size, (0, 0, 0.72), 'paper', bevel=0.03)
    for sx in (-1, 1):
        torus(f'bow{sx}', 0.15, 0.085, (sx * 0.22, sx * 0.1, 1.0), 'paper', rot=(math.pi / 2, 0, math.radians(24)), major_seg=44, minor_seg=16)
    uvsphere('knot', 0.13, (0, 0, 0.94), 'paper', seg=28, rings=18)
    # Its price: nothing, for now.
    cyl('coin', 0.34, 0.12, (0.4, -0.66, 0.34), 'role_marketer', verts=56, bevel=0.035, segments=4, rot=FRONT)
    torus('nought', 0.15, 0.05, (0.4, -0.73, 0.34), 'paper', rot=FRONT, major_seg=40, minor_seg=14).scale = (0.8, 1, 1.15)


def angle_onprem():
    _slab('house', [(-0.6, 0), (0.6, 0), (0.6, 0.86), (0, 1.3), (-0.6, 0.86)], 0.86, 0, 'paper', bevel=0.04)
    _slab('roof', [(-0.8, 0.72), (0, 1.32), (0.8, 0.72), (0.8, 0.92), (0, 1.54), (-0.8, 0.92)], 1.06, 0, 'led_red', bevel=0.05)
    for i, c in enumerate(('led_green', 'led_green', 'led_amber')):
        z = 0.18 + i * 0.28
        _slab(f'server{i}', _round(0.92, 0.23, 0.05, 0, z), 0.12, -0.45, 'plastic_charcoal', bevel=0.03)
        uvsphere(f'light{i}', 0.055, (-0.32, -0.51, z), c, seg=20, rings=14)
        _bar(f'slot{i}', 0.42, 0.14, z, -0.51, 'plastic_grey')


def angle_copilot():
    _robot(0, 0)
    # A flying helmet, its goggles pushed up, and a scarf.
    _turned('helmet', [(0.4, 0.92), (0.44, 0.97), (0.42, 1.12), (0.3, 1.3), (0.12, 1.38), (0.001, 1.39)], 0, 'wood_dark')
    for sx in (-1, 1):
        uvsphere(f'flap{sx}', 0.2, (sx * 0.38, 0.04, 0.8), 'wood_dark', seg=32, rings=20, scale=(0.5, 1, 1.3))
        cyl(f'lens{sx}', 0.14, 0.1, (sx * 0.18, -0.32, 1.13), 'screen_blue', verts=40, bevel=0.03, segments=4, rot=FRONT)
        torus(f'rim{sx}', 0.15, 0.05, (sx * 0.18, -0.34, 1.13), 'gold', rot=FRONT, major_seg=44, minor_seg=14)
    torus('scarf', 0.27, 0.12, (0, 0, 0.36), 'led_red', major_seg=48, minor_seg=16)
    _slab('end', [(0.06, 0.34), (0.28, 0.32), (0.34, 0.0), (0.12, -0.02)], 0.1, -0.34, 'led_red', bevel=0.035)


def angle_agent():
    lathe('suit', [(0.001, 0), (0.46, 0), (0.5, 0.08), (0.46, 0.3), (0.3, 0.46), (0.001, 0.5)], (0, 0, 0), 'plastic_charcoal', steps=56)
    _slab('shirt', [(-0.17, 0.46), (0, 0.1), (0.17, 0.46)], 0.1, -0.4, 'paper', bevel=0.02)
    _slab('tie', [(-0.055, 0.44), (-0.08, 0.16), (0, 0.06), (0.08, 0.16), (0.055, 0.44)], 0.08, -0.46, 'led_red', bevel=0.02)
    box('head', (0.74, 0.54, 0.54), (0, 0, 0.74), 'paper', bevel=0.14, segments=6)
    for sx in (-1, 1):
        cyl(f'ear{sx}', 0.11, 0.08, (sx * 0.4, 0, 0.72), 'role_support', verts=28, bevel=0.025, rot=(0, math.pi / 2, 0))
        _slab(f'glass{sx}', _round(0.29, 0.2, 0.07, sx * 0.17, 0.74), 0.08, -0.29, 'ink', bevel=0.03)
    _slab('bridge', _round(0.2, 0.06, 0.025, 0, 0.8), 0.06, -0.29, 'ink', bevel=0.02)
    lathe('hat', [(0.001, 0), (0.54, 0), (0.58, 0.04), (0.54, 0.08), (0.36, 0.09), (0.34, 0.3), (0.28, 0.38), (0.001, 0.34)], (0, 0, 0.96), 'fabric_navy', steps=56)
    cyl('ribbon', 0.37, 0.1, (0, 0, 1.11), 'led_red', verts=56, bevel=0.02)


def angle_summarizer():
    for i in range(7):
        box(f'page{i}', (1.0, 0.78, 0.115), (0.05 * math.sin(i * 2.3), 0.04 * math.cos(i * 1.7), 0.06 + i * 0.125), 'paper_loose' if i % 2 else 'paper', bevel=0.03, segments=3, rot=(0, 0, 0.09 * math.sin(i * 1.9)))
    _slab('note', _round(0.62, 0.62, 0.05, 0.3, 0.33), 0.08, -0.56, 'role_marketer', bevel=0.025)
    _bar('line', 0.4, 0.3, 0.4, -0.61, 'ink', h=0.09)
    _bar('rest', 0.22, 0.21, 0.23, -0.61, 'ink', h=0.09)


def angle_workflow():
    for i, (x, tilt, c) in enumerate(((-0.72, 54, 'role_engineer'), (-0.28, 36, 'role_support'), (0.16, 17, 'role_marketer'), (0.6, 0, 'led_red'))):
        t = math.radians(tilt)
        at = lambda u, y, w: (x + u * math.cos(t) + w * math.sin(t), y, -u * math.sin(t) + w * math.cos(t))
        box(f'tile{i}', (0.2, 0.62, 1.0), at(-0.1, 0, 0.5), c, bevel=0.05, segments=4, rot=(0, t, 0))
        for j, (y, w) in enumerate(((-0.14, 0.76), (0.14, 0.28))):
            cyl(f'pip{i}{j}', 0.09, 0.04, at(0.0, y, w), 'paper', verts=28, bevel=0.012, rot=(0, t + math.pi / 2, 0))


def angle_native():
    _slab('old', _round(1.3, 1.04, 0.1, -0.08, 0.66), 0.2, 0.08, 'wall_trim', bevel=0.05)
    _slab('bar', _round(1.3, 0.26, 0.09, -0.08, 1.05), 0.23, 0.08, 'plastic_grey', bevel=0.05)
    for i in range(3):
        uvsphere(f'dot{i}', 0.05, (-0.58 + i * 0.15, -0.05, 1.05), 'paper', seg=20, rings=12, scale=(1, 0.5, 1))
    _slab('chat', _round(1.16, 0.72, 0.24, 0.12, 0.5, n=10), 0.26, -0.2, 'role_support', bevel=0.08)
    _slab('tail', [(-0.24, 0.24), (-0.3, -0.06), (0.06, 0.2)], 0.2, -0.2, 'role_support', bevel=0.05)
    for i in range(3):
        uvsphere(f'word{i}', 0.095, (-0.16 + i * 0.28, -0.33, 0.5), 'paper', seg=28, rings=18, scale=(1, 0.6, 1))


def angle_voice():
    lathe('speaker', [(0.001, 0), (0.36, 0), (0.42, 0.06), (0.42, 0.82), (0.36, 0.94), (0.001, 0.96)], (0, 0, 0), 'role_sales', steps=56)
    torus('ring', 0.31, 0.05, (0, 0, 0.95), 'screen_cyan', major_seg=56, minor_seg=14)
    for r in range(3):
        for a in range(-2, 3):
            t = math.radians(a * 24 + (12 if r % 2 else 0) - 90)
            uvsphere(f'hole{r}{a}', 0.045, (0.395 * math.cos(t), 0.395 * math.sin(t), 0.22 + r * 0.17), 'ink', seg=14, rings=10)
    for sx in (-1, 1):
        for i, r in enumerate((0.64, 0.86)):
            _tube(f'wave{sx}{i}', _arc(0, 0.5, r, -30 + (0 if sx > 0 else 180), 30 + (0 if sx > 0 else 180)), 0.065, 'role_marketer')


def angle_vertical():
    # Every slider in the middle, and one turned all the way up.
    _slab('panel', _round(1.24, 1.4, 0.14, 0, 0.7), 0.2, 0, 'fabric_navy', bevel=0.055)
    for i, (z, c) in enumerate(((0.44, 'role_engineer'), (1.12, 'role_marketer'), (0.34, 'role_support'))):
        x = -0.36 + i * 0.36
        _tube(f'slot{i}', [(x, -0.1, 0.24), (x, -0.1, 1.16)], 0.045, 'ink')
        _tube(f'level{i}', [(x, -0.115, 0.24), (x, -0.115, z)], 0.05, c)
        _slab(f'knob{i}', _round(0.29, 0.2, 0.07, x, z), 0.16, -0.18, 'paper', bevel=0.045)


# Audiences: who a product is for

def audience_everybody():
    _person('c', -0.36, 0.52, 'led_red', 'skin_3', 'ink')
    _person('d', 0.36, 0.52, 'role_sales', 'skin_1', 'gold')
    _person('a', -0.68, 0.0, 'role_marketer', 'skin_4', 'ink', bun=True)
    _person('b', 0.0, -0.06, 'role_support', 'skin_2', 'wood_walnut')
    _person('e', 0.68, 0.0, 'role_engineer', 'skin_0', 'metal_soft', bun=True)


def audience_fans():
    _person('a', 0, 0, 'role_sales', 'skin_2', 'wood_walnut')
    # Holding a heart up over their head, with a wide open smile.
    _slab('smile', [(0.075 * math.cos(t), 0.735 + 0.08 * math.sin(t)) for t in (math.pi + math.pi * i / 16 for i in range(17))], 0.05, -0.225, 'wood_walnut', bevel=0.012)
    for sx in (-1, 1):
        _tube(f'arm{sx}', [(sx * 0.2, -0.02, 0.42), (sx * 0.44, -0.04, 0.54), (sx * 0.5, -0.06, 0.82)], 0.09, 'role_sales')
        uvsphere(f'hand{sx}', 0.125, (sx * 0.49, -0.06, 0.96), 'skin_2', seg=28, rings=18)
    _heart('heart', 0, 1.22, 0.62, 0.16, 'led_red')


def audience_companies():
    for name, x, y, w, h, color, cols, rows in (('low', -0.4, 0.0, 0.62, 0.98, 'role_engineer', 2, 3), ('high', 0.26, 0.14, 0.7, 1.62, 'fabric_navy', 2, 5)):
        box(name, (w, 0.6, h), (x, y, h / 2), color, bevel=0.045, segments=4)
        box(f'{name}roof', (w + 0.06, 0.66, 0.09), (x, y, h), 'metal_soft', bevel=0.03, segments=3)
        for r in range(rows):
            for c in range(cols):
                at = (x + (c - (cols - 1) / 2) * 0.28, h - 0.24 - r * 0.27)
                _slab(f'{name}pane{r}{c}', _round(0.18, 0.16, 0.03, *at), 0.05, y - 0.31, 'lamp_warm' if (r + c) % 3 else 'paper', bevel=0.015)
    # What its people carry in.
    _slab('case', _round(0.72, 0.5, 0.08, 0.12, 0.25), 0.24, -0.56, 'wood_dark', bevel=0.05)
    _slab('flap', _round(0.72, 0.24, 0.08, 0.12, 0.38), 0.28, -0.56, 'wood_walnut', bevel=0.05)
    _slab('lock', _round(0.14, 0.14, 0.03, 0.12, 0.27), 0.06, -0.71, 'gold', bevel=0.02)
    _tube('grip', _arc(0.12, 0.5, 0.14, 0, 180, -0.56), 0.04, 'wood_walnut')


# AI vendors: a mascot each, in the vendor's colour

def _eyes(z, y, gap=0.18, r=0.09, x=0.0):
    for sx in (-1, 1):
        uvsphere(f'eye{sx}', r, (x + sx * gap, y, z), 'eye', seg=28, rings=18, scale=(0.85, 0.5, 1.15))
        uvsphere(f'shine{sx}', r * 0.32, (x + sx * gap - r * 0.25, y - r * 0.42, z + r * 0.45), 'paper', seg=16, rings=10)


def model_claudius():
    # A clay bust of a small emperor, on its stand.
    cyl('stand', 0.3, 0.16, (0, 0, 0.0), 'wood_walnut', verts=48, bevel=0.04, segments=4)
    _turned('bust', [(0.24, 0.06), (0.4, 0.16), (0.52, 0.28), (0.46, 0.4), (0.26, 0.46), (0.001, 0.47)], 0, 'paper')
    sash = []
    for t in (i / 12 for i in range(13)):
        x, r = 0.56 * t - 0.3, 0.46 - 0.02 * t + 0.06 * math.sin(math.pi * t)
        sash.append((x, -0.7 * math.sqrt(r * r - x * x) - 0.015, 0.4 - 0.2 * t))
    _tube('sash', sash, 0.05, 'role_sales')
    uvsphere('head', 0.46, (0, 0, 0.84), 'out_orange', seg=56, rings=36)
    uvsphere('nose', 0.075, (0, -0.46, 0.76), 'out_orange', seg=24, rings=16)
    _tube('smile', [(x, -0.4 - 0.02 * (1 - (x / 0.1) ** 2), 0.62 + 2.4 * x * x) for x in (i / 80 - 0.1 for i in range(17))], 0.024, 'ink')
    _eyes(0.84, -0.415, 0.17, 0.095)
    for sx in (-1, 1):
        for i, a in enumerate((8, 34, 60, 86)):
            t = math.radians(-90 + sx * a)
            o = uvsphere(f'leaf{sx}{i}', 0.15, (0.42 * math.cos(t), 0.42 * math.sin(t), 1.07 + i * 0.012), 'gold', seg=24, rings=16, scale=(1.1, 0.45, 0.6))
            o.rotation_euler = (0, -sx * math.radians(28), t + math.pi / 2)


def model_chatgbt():
    # A chat bubble that is also a cat.
    _slab('bubble', _round(1.3, 0.98, 0.36, 0, 0.7, n=12), 0.4, 0.0, 'role_support', bevel=0.12, segments=6)
    _slab('tail', [(-0.4, 0.3), (-0.52, -0.06), (-0.04, 0.24)], 0.26, 0.0, 'role_support', bevel=0.06)
    for sx in (-1, 1):
        _slab(f'ear{sx}', [(sx * 0.2, 1.1), (sx * 0.58, 0.96), (sx * 0.55, 1.5)][::sx], 0.24, 0.0, 'role_support', bevel=0.06)
        _slab(f'inner{sx}', [(sx * 0.33, 1.14), (sx * 0.5, 1.08), (sx * 0.49, 1.34)][::sx], 0.06, -0.12, 'role_designer', bevel=0.02)
        for i in (-1, 1):
            _tube(f'whisker{sx}{i}', [(sx * 0.42, -0.2, 0.6 + i * 0.04), (sx * 0.7, -0.24, 0.6 + i * 0.1)], 0.026, 'paper')
    _eyes(0.8, -0.2, 0.25, 0.115)
    uvsphere('nose', 0.05, (0, -0.22, 0.64), 'role_designer', seg=20, rings=14, scale=(1.3, 0.7, 0.9))
    _tube('mouth', _front(_smooth([(-0.16, 0.53), (-0.09, 0.47), (0, 0.55), (0.09, 0.47), (0.16, 0.53)]), -0.21), 0.027, 'ink')


def _gem(p, x, y, z, s, material):
    cyl(f'{p}low', 0.03 * s, 0.62 * s, (x, y, z + 0.31 * s), material, verts=8, r2=0.5 * s, bevel=0.02)
    cyl(f'{p}top', 0.5 * s, 0.24 * s, (x, y, z + 0.74 * s), material, verts=8, r2=0.32 * s, bevel=0.02)


def model_gemenai():
    # Twin gems.
    _gem('a', -0.2, 0.2, 0.3, 1.2, 'role_engineer')
    _gem('b', 0.24, -0.34, 0.0, 0.98, 'screen_blue')
    _eyes(1.12, -0.36, 0.18, 0.1, x=-0.22)
    _eyes(0.64, -0.78, 0.15, 0.09, x=0.24)


def model_grokk():
    # A rock with opinions.
    _slab('rock', [(-0.6, 0.0), (0.56, 0.0), (0.7, 0.34), (0.56, 0.86), (0.2, 1.12), (-0.26, 1.06), (-0.62, 0.74), (-0.72, 0.3)], 0.86, 0.0, 'plastic_grey', bevel=0.17, segments=2)
    _eyes(0.58, -0.42, 0.24, 0.12)
    for sx in (-1, 1):
        _tube(f'brow{sx}', [(sx * 0.42, -0.45, 0.88), (sx * 0.12, -0.47, 0.76)], 0.055, 'ink')
    _tube('mouth', _front(_smooth([(-0.16, 0.24), (0, 0.31), (0.18, 0.27)]), -0.43), 0.04, 'ink')
    for i, (x, y, z, r) in enumerate(((-0.3, -0.1, 1.05, 0.17), (-0.08, -0.14, 1.12, 0.2), (0.14, -0.08, 1.12, 0.15))):
        uvsphere(f'moss{i}', r, (x, y, z), 'leaf', seg=28, rings=18, scale=(1.2, 1.1, 0.6))


def model_llamarama():
    lathe('neck', [(0.001, 0), (0.4, 0), (0.46, 0.08), (0.36, 0.34), (0.3, 0.6), (0.001, 0.62)], (0, 0.12, 0), 'role_sales', steps=56)
    uvsphere('head', 0.45, (0, 0, 0.88), 'role_sales', seg=56, rings=36, scale=(1, 0.95, 0.92))
    uvsphere('muzzle', 0.27, (0, -0.36, 0.75), 'paper', seg=44, rings=28, scale=(1.1, 0.95, 0.8))
    uvsphere('nose', 0.075, (0, -0.6, 0.84), 'ink', seg=20, rings=14, scale=(1.35, 0.6, 0.8))
    _eyes(1.0, -0.375, 0.23, 0.105)
    for sx in (-1, 1):
        o = uvsphere(f'ear{sx}', 0.25, (sx * 0.32, 0.08, 1.36), 'role_sales', seg=32, rings=20, scale=(0.5, 0.45, 1.2))
        o.rotation_euler = (0, sx * math.radians(16), 0)
        o = uvsphere(f'inner{sx}', 0.16, (sx * 0.32, 0.0, 1.36), 'role_designer', seg=28, rings=18, scale=(0.45, 0.4, 1.2))
        o.rotation_euler = (0, sx * math.radians(16), 0)
    for i, (x, y, z, r) in enumerate(((0, -0.14, 1.27, 0.19), (-0.17, -0.02, 1.25, 0.16), (0.17, -0.02, 1.25, 0.16), (0, 0.08, 1.34, 0.18))):
        uvsphere(f'tuft{i}', r, (x, y, z), 'paper', seg=28, rings=18)
    torus('scarf', 0.36, 0.11, (0, 0.1, 0.38), 'role_marketer', major_seg=48, minor_seg=16)
    for i, x in enumerate((0.14, 0.3)):
        _slab(f'tassel{i}', _round(0.15, 0.3, 0.05, x, 0.19), 0.1, -0.36, 'role_marketer', bevel=0.035)


def model_deepsleep():
    uvsphere('sleeper', 0.56, (0, 0, 0.54), 'marker_blue', seg=60, rings=40, scale=(1.08, 1, 0.95))
    for sx in (-1, 1):
        _tube(f'eye{sx}', [(x, y - 0.01, z) for x, y, z in _arc(sx * 0.22, 0.58, 0.11, 200, 340, y=-0.52)], 0.032, 'ink')
        uvsphere(f'cheek{sx}', 0.09, (sx * 0.38, -0.41, 0.42), 'role_designer', seg=24, rings=16, scale=(1, 0.5, 0.7))
    uvsphere('mouth', 0.06, (0.02, -0.545, 0.38), 'ink', seg=20, rings=14, scale=(1, 0.4, 1.1))
    lean = (0, math.radians(20), 0)
    torus('brim', 0.42, 0.085, (0.1, 0, 0.94), 'role_sales', rot=lean, major_seg=56, minor_seg=18)
    # The cap's rings follow its lean, striped like a nightcap.
    for i, (r, r2, c) in enumerate(((0.42, 0.34, 'paper'), (0.34, 0.26, 'role_sales'), (0.26, 0.18, 'paper'))):
        d = 0.09 + i * 0.17
        cyl(f'cap{i}', r, 0.18, (0.1 + d * math.sin(lean[1]), 0, 0.96 + d * math.cos(lean[1])), c, verts=56, r2=r2, bevel=0.015, rot=lean)
    _tube('tip', [(0.3, 0, 1.44), (0.48, 0, 1.46), (0.64, 0, 1.3)], 0.14, 'role_sales')
    uvsphere('bobble', 0.15, (0.7, 0, 1.14), 'role_marketer', seg=32, rings=20)
    for i, (x, z, k) in enumerate(((-0.5, 1.14, 0.14), (-0.22, 1.5, 0.11))):
        zed = [(x - k, z + k), (x + k, z + k), (x - k, z - k), (x + k, z - k)]
        for j in range(3):
            _tube(f'z{i}{j}', _front(zed[j:j + 2], -0.1), 0.05, 'role_marketer')


def model_mistrale():
    # A warm southern wind in a beret.
    for i, (x, y, z, r) in enumerate(((-0.38, 0.04, 0.42, 0.34), (0.0, 0, 0.56, 0.48), (0.4, 0.04, 0.44, 0.35), (-0.12, -0.04, 0.32, 0.32), (0.2, -0.04, 0.32, 0.32))):
        uvsphere(f'puff{i}', r, (x, y, z), 'role_marketer', seg=48, rings=30)
    _eyes(0.62, -0.45, 0.18, 0.095)
    for sx in (-1, 1):
        uvsphere(f'cheek{sx}', 0.08, (sx * 0.31, -0.39, 0.48), 'out_orange', seg=24, rings=16, scale=(1, 0.5, 0.7))
    torus('blow', 0.055, 0.032, (0.0, -0.48, 0.42), 'ink', rot=FRONT, major_seg=28, minor_seg=12)
    o = uvsphere('beret', 0.44, (0.06, 0, 1.0), 'led_red', seg=48, rings=30, scale=(1.05, 1, 0.34))
    o.rotation_euler = (0, math.radians(12), 0)
    _tube('stalk', [(0.09, 0, 1.12), (0.12, 0, 1.22)], 0.04, 'led_red')
    lean = math.radians(52)
    s, c = math.sin(lean), math.cos(lean)
    uvsphere('baguette', 0.5, (0.36, -0.52, 0.22), 'wood_honey', seg=40, rings=26, scale=(0.24, 0.24, 1.0)).rotation_euler = (0, lean, 0)
    for i in (-1, 0, 1):
        o = uvsphere(f'cut{i}', 0.09, (0.36 + i * 0.22 * s, -0.625, 0.22 + i * 0.22 * c), 'wood_light', seg=20, rings=14, scale=(0.38, 0.35, 1.0))
        o.rotation_euler = (0, lean - math.radians(40), 0)


# Marks over people's heads. The game draws them about 30 px tall, so each is one or two very fat shapes,
# centred on the origin of a cream bubble whose tail points down at the head. The bubble and its
# tail sit in a tan rim, so they keep their edge over a pale floor.

def _bubble():
    def disc(r):
        return [(r * math.cos(2 * math.pi * i / 72), r * math.sin(2 * math.pi * i / 72)) for i in range(72)]
    _slab('rim', disc(0.77), 0.2, 0.04, 'cardboard', bevel=0.07)
    _slab('bubble', disc(0.7), 0.24, 0.0, 'wall_cream', bevel=0.07)
    _slab('tail_rim', [(-0.25, -0.62), (0.25, -0.62), (0.0, -1.02)], 0.16, 0.05, 'cardboard', bevel=0.05)
    _slab('tail', [(-0.19, -0.58), (0.19, -0.58), (0.0, -0.9)], 0.2, 0.0, 'wall_cream', bevel=0.05)


def _turned(name, profile, y, material):
    """A turned shape, a little flattened, with its (radius, height) profile drawn as a smooth curve."""
    ends, out = [profile[0], *profile, profile[-1]], []
    for a, b, c, d in zip(ends, ends[1:], ends[2:], ends[3:]):
        for t in (i / 6 for i in range(6)):
            out.append(tuple(0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3) for p, q, r, s in zip(a, b, c, d)))
    lathe(name, [(max(0.001, r), z) for r, z in [*out, profile[-1]]], (0, y, 0), material, steps=72).scale = (1, 0.7, 1)


def _ball(name, x, z, r, material, y=-0.16, flat=0.6):
    uvsphere(name, r, (x, y, z), material, seg=36, rings=24, scale=(1, flat, 1))


def _note(x, z, material, flag=True, s=1.0):
    """An eighth note, its head centred on (x, z)."""
    head = [(0.21 * math.cos(t), 0.155 * math.sin(t)) for t in (2 * math.pi * i / 36 for i in range(36))]
    lean = math.radians(20)
    _slab('head', [(x + s * (a * math.cos(lean) - b * math.sin(lean)), z + s * (a * math.sin(lean) + b * math.cos(lean))) for a, b in head], 0.2, -0.2, material, bevel=0.07)
    _tube('stem', [(x + 0.15 * s, -0.2, z + 0.05 * s), (x + 0.15 * s, -0.2, z + 0.68 * s)], 0.06 * s, material)
    if flag:
        _tube('flag', [(x + s * a, -0.2, z + s * b) for a, b in ((0.17, 0.62), (0.22, 0.57), (0.29, 0.52), (0.35, 0.46), (0.385, 0.38), (0.38, 0.3), (0.35, 0.23))], 0.055 * s, material)


def mark_sweat():
    _bubble()
    _turned('drop', [(0.001, -0.54), (0.2, -0.505), (0.35, -0.38), (0.395, -0.2), (0.34, 0.0), (0.2, 0.26), (0.075, 0.48), (0.001, 0.57)], -0.16, 'screen_blue')
    _ball('shine', -0.16, -0.22, 0.085, 'paper', y=-0.39)


def mark_sparkle():
    _bubble()
    _slab('big', _star(-0.1, -0.06, 0.52, 0.17, 4), 0.2, -0.2, 'role_marketer', bevel=0.05)
    _slab('small', _star(0.36, 0.34, 0.24, 0.085, 4), 0.16, -0.2, 'role_designer', bevel=0.035)


def mark_storm():
    _bubble()
    for i, (x, z, r) in enumerate(((-0.27, 0.12, 0.22), (0.02, 0.27, 0.27), (0.3, 0.13, 0.21), (0.02, 0.09, 0.22))):
        _ball(f'puff{i}', x, z, r, 'role_security')
    _slab('bolt', [(0.1, 0.06), (-0.2, -0.27), (-0.02, -0.27), (-0.12, -0.58), (0.24, -0.16), (0.05, -0.16), (0.26, 0.06)], 0.14, -0.34, 'screen_amber', bevel=0.035)


def mark_lightbulb():
    _bubble()
    _turned('bulb', [(0.12, -0.3), (0.17, -0.24), (0.24, -0.1), (0.36, 0.06), (0.4, 0.22), (0.35, 0.4), (0.2, 0.53), (0.001, 0.57)], -0.16, 'screen_amber')
    for i, (z, r) in enumerate(((-0.33, 0.2), (-0.47, 0.15))):
        lathe(f'screw{i}', [(0.001, -0.06), (r - 0.03, -0.06), (r, -0.03), (r, 0.03), (r - 0.03, 0.06), (0.001, 0.06)], (0, -0.18, z), 'metal_dark', steps=36)
    _ball('shine', -0.16, 0.3, 0.08, 'paper', y=-0.38)


def mark_heart():
    _bubble()
    _heart('heart', 0, 0.02, 0.5, -0.2, 'led_red')


def mark_zzz():
    _bubble()
    for i, (x, z, s) in enumerate(((-0.22, -0.18, 0.26), (0.37, 0.36, 0.15))):
        ends = [(x - s, z + s), (x + s, z + s), (x - s, z - s), (x + s, z - s)]
        for j in range(3):
            _tube(f'z{i}bar{j}', [(a, -0.2 - 0.006 * j, b) for a, b in ends[j:j + 2]], s * 0.34, 'role_sales')


def mark_exclamation():
    _bubble()
    _turned('bar', [(0.001, -0.15), (0.1, -0.12), (0.145, -0.02), (0.18, 0.18), (0.205, 0.4), (0.15, 0.54), (0.001, 0.58)], -0.18, 'alarm_red')
    _ball('dot', 0, -0.4, 0.175, 'alarm_red', y=-0.18, flat=0.8)


def mark_music():
    _bubble()
    _note(-0.3, -0.3, 'role_engineer', flag=False)
    _note(0.23, -0.2, 'role_engineer', flag=False)
    _tube('beam', [(-0.15, -0.2, 0.36), (0.38, -0.2, 0.46)], 0.09, 'role_engineer')


def mark_typing():
    _bubble()
    for i in range(3):
        _ball(f'dot{i}', -0.38 + i * 0.38, 0, 0.15, 'plastic_charcoal', y=-0.17, flat=1)


def mark_tired():
    _bubble()
    _slab('cell', _round(1.02, 0.66, 0.15, -0.05, 0, n=8), 0.2, -0.16, 'metal_dark', bevel=0.05)
    _slab('cap', _round(0.14, 0.3, 0.05, 0.52, 0), 0.16, -0.16, 'metal_dark', bevel=0.04)
    _slab('window', _round(0.8, 0.44, 0.07, -0.05, 0), 0.06, -0.25, 'paper_loose', bevel=0.02)
    _slab('charge', _round(0.24, 0.44, 0.06, -0.33, 0), 0.1, -0.28, 'led_red', bevel=0.03)


def mark_music_like():
    _bubble()
    _note(-0.24, -0.32, 'role_engineer', s=1.1)
    _heart('heart', 0.33, -0.16, 0.25, -0.26, 'led_red')


def mark_music_dislike():
    _bubble()
    _note(-0.1, -0.32, 'metal_dark', s=1.1)
    _tube('strike', [(-0.42, -0.4, 0.42), (0.42, -0.4, -0.42)], 0.055, 'alarm_red')


def mark_study():
    _bubble()
    _slab('cap', [(-0.31, 0.02), (0.31, 0.02), (0.29, -0.3), (0.16, -0.38), (-0.16, -0.38), (-0.29, -0.3)], 0.2, -0.16, 'fabric_navy', bevel=0.05)
    _slab('board', [(-0.6, 0.14), (0, 0.42), (0.6, 0.14), (0, -0.14)], 0.2, -0.24, 'role_engineer', bevel=0.045)
    _tube('cord', [(0, -0.38, 0.14), (0.42, -0.38, 0.07), (0.44, -0.38, -0.2)], 0.04, 'screen_amber')
    _ball('tassel', 0.44, -0.29, 0.11, 'screen_amber', y=-0.36, flat=0.8)


# Moods in the staff table, team picker and top bar. They are drawn 12 to 19 px tall, so each has its own
# colour as well as its own face, and eyes and mouth are as fat as they can be.

def _head(material):
    _ball('head', 0, 0, 0.7, material, y=0)


def _on(x, z):
    """The point of the head's surface at (x, z)."""
    return (x, -0.42 * math.sqrt(1 - (x * x + z * z) / 0.49) - 0.01, z)


def _stroke(name, pts, r=0.075, material='eye'):
    _tube(name, [_on(x, z) for x, z in pts], r, material)


def mood_ok():
    _head('screen_amber')
    for sx in (-1, 1):
        uvsphere(f'eye{sx}', 0.105, _on(sx * 0.24, 0.17), 'eye', seg=28, rings=18, scale=(1, 0.6, 1.35))
        uvsphere(f'cheek{sx}', 0.105, _on(sx * 0.44, -0.06), 'blush', seg=28, rings=18, scale=(1, 0.3, 0.8))
    _stroke('smile', [(0.31 * math.cos(t), -0.08 + 0.29 * math.sin(t)) for t in (math.radians(200 + 140 * i / 20) for i in range(21))])


def mood_coasting():
    _head('metal_soft')
    for sx in (-1, 1):
        _stroke(f'eye{sx}', [(sx * 0.15, 0.14), (sx * 0.36, 0.14)])
    _stroke('mouth', [(-0.23 + 0.046 * i, -0.24) for i in range(11)])


def mood_burnout():
    _head('metal_dark')      # burnt to charcoal, which also stands clear of the red badge it sits on
    for sx in (-1, 1):
        for d in (-1, 1):
            _stroke(f'eye{sx}{d}', [(sx * 0.27 - 0.11, 0.15 - 0.11 * d), (sx * 0.27 + 0.11, 0.15 + 0.11 * d)], 0.06, 'screen_amber')
    _stroke('mouth', [(-0.32 + 0.016 * i, -0.27 - 0.085 * math.cos(math.radians(13.5 * i))) for i in range(41)], 0.068, 'screen_amber')


def mood_away():
    _tube('handle', [(0.24, 0, 0.4), *_arc(0.1, 0.56, 0.14, 0, 90, n=8), *_arc(-0.1, 0.56, 0.14, 90, 180, n=8), (-0.24, 0, 0.4)], 0.075, 'wood_walnut')
    _slab('case', _round(1.36, 0.98, 0.2, 0, -0.06, n=8), 0.42, 0, 'fabric_terracotta', bevel=0.1)
    for sx in (-1, 1):
        _slab(f'strap{sx}', _round(0.17, 1.02, 0.04, sx * 0.36, -0.06), 0.47, 0, 'screen_amber', bevel=0.03)
