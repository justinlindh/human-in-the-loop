"""The office's soft furniture: rounded boards, stuffed cushions, broad leaves and bent tubes, and the
pieces built from them that several models share. Conventions are kit.py's: a name prefix p, a
placement x, y, z, rz, and a returned list of static parts to join. Screens and LEDs are separate
named objects and are not returned."""
import math
import random
import numpy as np
import bpy
import bmesh
from mathutils import Vector
from common import mat, _finish, box, cyl, lathe, plane, place, torus
from sculpt import Field, ellipsoid, tube

GREENS = ['leaf', 'leaf_dark', 'leaf', 'leaf_light']


# ---- shapes -----------------------------------------------------------------------------------

def slab(name, w, d, t, r, loc, material, bevel=0.01, segments=1, n=3, rot=(0, 0, 0)):
    """A board with rounded corners: w by d in plan, t thick, centred on loc. n is steps per corner."""
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, -t / 2)) for x, y in pts]
    hi = [bm.verts.new((x, y, t / 2)) for x, y in pts]
    bm.faces.new(list(reversed(lo)))
    bm.faces.new(hi)
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    if not bevel:
        # Without a bevel the rim is a hard edge, or the flat faces would shade as if they bulged.
        for e in bm.edges:
            if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6:
                e.smooth = False
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler = loc, rot
    for s in bpy.context.selected_objects:
        s.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    return _finish(o, name, material, bevel, segments)


def front(name, w, h, t, r, x, y, z, material, bevel=0.0, n=2, segments=1):
    """A rounded panel facing the viewer, its middle at depth y."""
    return slab(name, w, h, t, r, (x, y, z), material, bevel=bevel, segments=segments, n=n, rot=(math.pi / 2, 0, 0))


def leaf(name, base, yaw, pitch, L, W, droop, material, stations=4, cup=0.25, t=0.004):
    """A broad leaf: a curved, creased blade with a top and an underside, growing from base."""
    out, up = Vector((math.cos(yaw), math.sin(yaw), 0)), Vector((0, 0, 1))
    side = Vector((-math.sin(yaw), math.cos(yaw), 0))
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rows, p = [], Vector(base)
    for i in range(stations + 1):
        u = i / stations
        a = pitch - droop * u
        fwd = out * math.cos(a) + up * math.sin(a)
        nrm = up * math.cos(a) - out * math.sin(a)
        w = W * math.sin(math.pi * min(1, u ** 0.8 * 0.93 + 0.04)) ** 0.62 * 0.5
        rows.append((p.copy(), nrm, max(w, 0.0015)))
        p = p + fwd * (L / stations)

    def sheet(sgn):
        return [[bm.verts.new(q + side * (s * w) + nrm * (abs(s) * w * cup + sgn * t / 2 * (1 - 0.6 * abs(s)))) for s in (-1, 0, 1)] for q, nrm, w in rows]
    T, B = sheet(1), sheet(-1)
    for i in range(stations):
        for j in range(2):
            bm.faces.new((T[i][j], T[i + 1][j], T[i + 1][j + 1], T[i][j + 1]))
            bm.faces.new((B[i][j], B[i][j + 1], B[i + 1][j + 1], B[i + 1][j]))
    bm.normal_update()
    if T[2][1].normal.dot(rows[2][1]) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(material))
    me.shade_smooth()
    return o


def pipe(name, pts, radii, material, tris, k=0.012, voxel=0.004):
    """A bent tube through pts, its joints blended."""
    P = np.array(pts, dtype=np.float32)
    m = max(radii) + 0.03
    F = Field(tuple(P.min(0) - m), tuple(P.max(0) + m), voxel)
    F.add(tube(pts, radii, k))
    return F.mesh(name, tris, mat(material))


def squash(parts, kx, ky, kz):
    for o in parts:
        o.location = (o.location[0] * kx, o.location[1] * ky, o.location[2] * kz)
        for v in o.data.vertices:
            v.co = (v.co[0] * kx, v.co[1] * ky, v.co[2] * kz)
    return parts


def settle(parts, x, y, z, rz=0):
    for o in parts:
        o.location.z += z
    return place(parts, x, y, rz)


# ---- screens ----------------------------------------------------------------------------------

def monitor(p, x=0, y=0, z=0, rz=0, W=0.62, H=0.38, screen='monitor_screen'):
    Z = 0.37
    parts = [
        front(f'{p}front', 0.62, 0.38, 0.026, 0.026, 0, -0.0045, Z, 'plastic_charcoal', n=3),
        front(f'{p}shell', 0.608, 0.373, 0.034, 0.03, 0, 0.021, Z, 'plastic_white', bevel=0.013, n=3),
        front(f'{p}hub', 0.13, 0.13, 0.04, 0.03, 0, 0.042, Z - 0.04, 'metal_soft', n=3),
        pipe(f'{p}neck', [(0, 0.062, 0.03), (0, 0.072, 0.13), (0, 0.05, 0.32)], [0.026, 0.022, 0.024], 'metal_soft', 64, voxel=0.005),
        slab(f'{p}foot', 0.24, 0.165, 0.02, 0.065, (0, 0.021, 0.01), 'plastic_white', bevel=0.007),
    ]
    settle(squash(parts, W / 0.62, 1, H / 0.38), x, y, z, rz)
    settle([plane(screen, W - 0.04, H - 0.05, (0, -0.0184, Z * H / 0.38 + 0.006), 'screen')], x, y, z, rz)
    return parts


def laptop(p, x=0, y=0, z=0, rz=0, screen='laptop_screen'):
    W, D, tilt = 0.34, 0.24, math.radians(-18)
    lean = (math.pi / 2 + tilt, 0, 0)
    hz, hy = 0.018 + 0.11 * math.cos(tilt), D / 2 + 0.11 * math.sin(-tilt) - 0.005
    ny, nz = -math.cos(tilt), math.sin(-tilt)      # the way the screen faces
    parts = [
        slab(f'{p}base', W, D, 0.018, 0.022, (0, 0, 0.009), 'metal_soft', bevel=0.006),
        slab(f'{p}keys', W - 0.05, D * 0.42, 0.003, 0.008, (0, 0.025, 0.019), 'plastic_charcoal', bevel=0, n=1),
        slab(f'{p}track', 0.1, 0.055, 0.003, 0.008, (0, -0.075, 0.0185), 'plastic_white', bevel=0, n=1),
        slab(f'{p}lid', W, 0.226, 0.012, 0.022, (0, hy, hz), 'metal_soft', bevel=0.004, rot=lean),
        slab(f'{p}bezel', W - 0.012, 0.212, 0.002, 0.016, (0, hy + 0.0062 * ny, hz + 0.0062 * nz), 'plastic_charcoal', bevel=0, rot=lean),
        cyl(f'{p}mark', 0.02, 0.003, (0, hy - 0.007 * ny, hz - 0.007 * nz), 'plastic_white', verts=10, bevel=0, rot=lean),
    ]
    settle(parts, x, y, z, rz)
    settle([plane(screen, W - 0.03, 0.19, (0, hy + 0.0078 * ny, hz + 0.0078 * nz), 'screen', rot=lean)], x, y, z, rz)
    return parts


# ---- plants -----------------------------------------------------------------------------------

def tall_plant(p='', seed=5, sparse=False):
    """Three woody stems of broad leaves in a banded pot on a saucer. sparse is for smaller ones."""
    rnd = random.Random(seed)
    fewer, steps = (2, 3) if sparse else (0, 4)
    parts = [
        lathe(f'{p}pot', [(0.001, 0.02), (0.15, 0.02), (0.165, 0.035), (0.215, 0.31), (0.243, 0.32), (0.25, 0.345), (0.25, 0.39), (0.238, 0.405), (0.205, 0.37)], (0, 0, 0), 'pot_terracotta', steps=18),
        lathe(f'{p}saucer', [(0.2, 0.0), (0.225, 0.03), (0.15, 0.03)], (0, 0, 0), 'pot_cream', steps=18),
        lathe(f'{p}band', [(0.1885, 0.15), (0.19, 0.147), (0.2065, 0.243), (0.205, 0.246)], (0, 0, 0), 'pot_cream', steps=18),
        cyl(f'{p}soil', 0.21, 0.02, (0, 0, 0.375), 'soil', verts=14, bevel=0),
    ]
    k = 0
    for s, ((x0, y0), (x1, y1), top, n) in enumerate([((0, 0), (0.05, -0.03), 1.2, 9), ((-0.06, 0.03), (-0.2, 0.09), 0.93, 7), ((0.07, 0.04), (0.2, 0.12), 0.8, 6)]):
        n -= fewer
        mid = ((x0 + x1) / 2 + 0.02 * (-1) ** s, (y0 + y1) / 2, (0.38 + top) / 2)
        parts.append(pipe(f'{p}stem{s}', [(x0, y0, 0.37), mid, (x1, y1, top)], [0.02, 0.017, 0.012], 'wood_dark', 48, voxel=0.006))
        for i in range(n):
            u = (i + 0.5) / n
            h = top - (1 - u) * (top - 0.38) * 0.62
            f = (h - 0.38) / (top - 0.38)
            b = (x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, h)
            yaw = s * 1.3 + i * 2.4 + rnd.uniform(-0.2, 0.2)
            L = 0.38 - 0.09 * u + rnd.uniform(-0.02, 0.03)
            parts.append(leaf(f'{p}leaf{k}', b, yaw, math.radians(26 + 40 * u), L, L * 0.66, math.radians(66), GREENS[(i + s) % 4], stations=steps))
            k += 1
        parts.append(leaf(f'{p}leaf{k}', (x1, y1, top - 0.02), s * 2.0, math.radians(76), 0.27, 0.15, math.radians(30), 'leaf_light'))
        k += 1
    return parts


def bush(p='', seed=9):
    """Three rings of broad leaves in a cream pot dipped in terracotta."""
    rnd = random.Random(seed)
    parts = [
        lathe(f'{p}pot', [(0.105, 0), (0.12, 0.012), (0.158, 0.13), (0.162, 0.2), (0.155, 0.225), (0.14, 0.228), (0.135, 0.21)], (0, 0, 0), 'pot_cream', steps=16),
        lathe(f'{p}dip', [(0.1065, 0.001), (0.122, 0.012), (0.1435, 0.078), (0.141, 0.08)], (0, 0, 0), 'pot_terracotta', steps=16),
        cyl(f'{p}soil', 0.139, 0.012, (0, 0, 0.21), 'soil', verts=14, bevel=0),
    ]
    k = 0
    for ring, (n, pitch, L, r) in enumerate([(6, 34, 0.21, 0.05), (5, 58, 0.26, 0.03), (4, 80, 0.29, 0.012)]):
        for i in range(n):
            yaw = i * 2 * math.pi / n + ring * 0.5 + rnd.uniform(-0.12, 0.12)
            b = (math.cos(yaw) * r, math.sin(yaw) * r, 0.212)
            parts.append(leaf(f'{p}leaf{k}', b, yaw, math.radians(pitch + rnd.uniform(-5, 5)), L, L * 0.6, math.radians(60 - ring * 12), GREENS[(i + ring * 2) % 4]))
            k += 1
    return parts


def shelf_pot(p, pot):
    return [
        lathe(f'{p}pot', [(0.105, 0), (0.158, 0.13), (0.162, 0.2), (0.15, 0.228), (0.135, 0.21)], (0, 0, 0), pot, steps=12),
        cyl(f'{p}soil', 0.137, 0.012, (0, 0, 0.21), 'soil', verts=12, bevel=0),
    ]


def blades(p='', seed=0, pot='pot_terracotta'):
    """A small pot of upright sword leaves."""
    rnd = random.Random(seed)
    parts = shelf_pot(p, pot)
    for i in range(8):
        yaw, r = i * 2.4, 0.02 + 0.011 * i
        parts.append(leaf(f'{p}blade{i}', (math.cos(yaw) * r, math.sin(yaw) * r, 0.2), yaw, math.radians(88 - i * 1.6), 0.46 - 0.024 * i + rnd.uniform(-0.03, 0.03), 0.085, math.radians(-4), ['leaf_dark', 'leaf_dark', 'leaf_light'][i % 3], stations=3, cup=0.5))
    return parts


def mop(p='', seed=0, pot='fabric_teal'):
    """A small pot with a clipped ball of tight leaves."""
    rnd = random.Random(seed)
    F = Field((-0.24, -0.24, 0.15), (0.24, 0.24, 0.57), 0.009)
    for c, r in (((0, 0, 0.36), 0.135), ((0.05, -0.03, 0.29), 0.1)):
        F.add(ellipsoid(c, (r, r, r * 0.88)), 0.02)
        m = int(60 * (r / 0.2) ** 2)
        for i in range(m):
            z = 1 - (i + 0.5) / m * 1.9
            a, q, t = i * 2.39996 + rnd.uniform(-0.25, 0.25), math.sqrt(max(0, 1 - z * z)), 0.036 * rnd.uniform(0.75, 1.2)
            F.add(ellipsoid((c[0] + q * math.cos(a) * r, c[1] + q * math.sin(a) * r, c[2] + z * r * 0.88), (t, t, t * 0.8)), 0.022)
    return shelf_pot(p, pot) + [F.mesh(f'{p}mop', 200,mat('leaf_light'), soft=2.6)]


def trailing_plant(p, x, y, z, s=1.0, seed=2):
    """A small square pot with three vines hanging over its front edge."""
    rnd = random.Random(seed)
    parts = [slab(f'{p}tp', 0.19, 0.19, 0.13, 0.05, (0, 0, 0.065), ['pot_terracotta', 'pot_cream', 'rug_mustard'][seed % 3], bevel=0)]
    for i in range(6):
        parts.append(leaf(f'{p}top{i}', (0, 0, 0.12), i * 1.05, math.radians(48), 0.17, 0.11, math.radians(70), GREENS[(i + seed) % 4], stations=2))
    for v in range(3):
        px, py, pz = (v - 1) * 0.075, -0.1, 0.12
        for j in range(3 + (v + seed) % 2):
            parts.append(leaf(f'{p}vine{v}{j}', (px, py, pz), -math.pi / 2 + (-1) ** j * 0.9, math.radians(-25), 0.1, 0.075, math.radians(50), GREENS[(j + v) % 4], stations=2))
            pz -= 0.062
            py -= 0.006 + rnd.uniform(0, 0.004)
    return settle(squash(parts, s, s, s), x, y, z)


def rosette(p='', seed=0, pot='pot_cream'):
    """A small potted rosette, for shelves and tops."""
    rnd = random.Random(seed)
    return shelf_pot(p, pot) + [leaf(f'{p}ros{i}', (0, 0, 0.21), i * 2.4 + rnd.uniform(-0.1, 0.1), math.radians(30 + i * 5.5), 0.25, 0.15, math.radians(50 - i * 2), GREENS[(i + seed) % 4], stations=2) for i in range(9)]


# ---- coffee -----------------------------------------------------------------------------------

def mug(p, x, y, z, material='mug'):
    return [
        lathe(f'{p}mug', [(0.03, 0), (0.041, 0.012), (0.045, 0.09), (0.039, 0.09), (0.036, 0.03), (0.001, 0.03)], (x, y, z), material, steps=11),
        torus(f'{p}mugh', 0.022, 0.0075, (x + 0.05, y, z + 0.05), material, rot=(math.pi / 2, 0, 0), major_seg=9, minor_seg=4),
    ]


def counter(p, x=0, y=0, rz=0, W=0.95, D=0.56, H=0.82, body='laminate', top='wood_honey', doors=2):
    parts = [
        slab(f'{p}cabinet', W, D - 0.04, H - 0.1, 0.03, (0, 0.02, 0.07 + (H - 0.1) / 2), body, bevel=0.01, n=2),
        slab(f'{p}kick', W - 0.08, D - 0.12, 0.08, 0.02, (0, 0.04, 0.04), 'wood_walnut', bevel=0, n=2),
        slab(f'{p}counter', W + 0.05, D + 0.04, 0.05, 0.035, (0, 0, H), top, bevel=0.016, segments=2),
    ]
    dw = W / doors
    for i in range(doors):
        dx = -W / 2 + dw * (i + 0.5)
        parts.append(front(f'{p}door{i}', dw - 0.05, H - 0.2, 0.024, 0.03, dx, -D / 2 + 0.004, 0.09 + (H - 0.2) / 2, body, bevel=0.008))
        parts.append(front(f'{p}pull{i}', 0.13, 0.026, 0.03, 0.012, dx, -D / 2 - 0.02, H - 0.17, 'wood_dark', bevel=0.004))
    return place(parts, x, y, rz)


def drip_maker(p, x, y, z, body='plastic_charcoal', label='mug'):
    """A filter machine: a tower and a head over a round glass jug, half full."""
    parts = [
        slab(f'{p}base', 0.22, 0.27, 0.045, 0.05, (0, 0, 0.0225), body, bevel=0.012),
        slab(f'{p}tower', 0.2, 0.09, 0.32, 0.035, (0, 0.09, 0.18), body, bevel=0),
        slab(f'{p}head', 0.22, 0.25, 0.085, 0.06, (0, 0.01, 0.315), body, bevel=0.02),
        front(f'{p}face', 0.12, 0.03, 0.01, 0.01, 0, -0.117, 0.315, label),
        lathe(f'{p}brew', [(0.068, 0.0), (0.084, 0.04), (0.08, 0.085)], (0, -0.04, 0.046), 'coffee', steps=16),
        lathe(f'{p}glass', [(0.08, 0.085), (0.06, 0.13), (0.052, 0.15), (0.058, 0.16), (0.001, 0.158)], (0, -0.04, 0.046), 'glass_frame', steps=16),
        torus(f'{p}jugh', 0.042, 0.011, (0, -0.145, 0.115), 'plastic_charcoal', rot=(math.pi / 2, 0, math.pi / 2), major_seg=12, minor_seg=5),
    ]
    return settle(parts, x, y, z)


def espresso_machine(p, x, y, z, s=1.0, body='plastic_charcoal', groups=1, led='coffee_led'):
    """A lever machine with a coloured top, cups warming on it and a mug under each group."""
    W = 0.36 * (1 + 0.45 * (groups - 1))
    accent = 'fabric_mustard' if groups == 1 else 'fabric_terracotta'
    parts = [
        slab(f'{p}back', W, 0.2, 0.36, 0.05, (0, 0.11, 0.2), body, bevel=0),
        slab(f'{p}head', W + 0.02, 0.37, 0.15, 0.06, (0, 0.035, 0.345), accent, bevel=0.03, segments=2),
        slab(f'{p}tray', W, 0.36, 0.045, 0.05, (0, 0.0, 0.024), body, bevel=0.012),
        slab(f'{p}grid', W - 0.08, 0.16, 0.006, 0.02, (0, -0.08, 0.049), 'metal_dark', bevel=0, n=1),
        slab(f'{p}warmer', W - 0.06, 0.26, 0.016, 0.04, (0, 0.04, 0.426), 'metal_soft', bevel=0),
        front(f'{p}plate', W - 0.06, 0.09, 0.02, 0.025, 0, -0.147, 0.352, 'metal_soft'),
        cyl(f'{p}gauge', 0.03, 0.012, (W / 2 - 0.085, -0.162, 0.352), 'mug', verts=12, bevel=0, rot=(math.pi / 2, 0, 0)),
        box(f'{p}needle', (0.005, 0.004, 0.024), (W / 2 - 0.083, -0.17, 0.357), 'metal_dark', bevel=0, rot=(0, 0.6, 0)),
        pipe(f'{p}wand', [(W / 2 - 0.02, -0.1, 0.3), (W / 2 + 0.03, -0.13, 0.27), (W / 2 + 0.035, -0.14, 0.12)], [0.011, 0.01, 0.009], 'metal_soft', 54),
    ]
    for g in range(groups):
        gx = (g - (groups - 1) / 2) * 0.2
        parts.append(cyl(f'{p}group{g}', 0.05, 0.05, (gx, -0.08, 0.255), 'metal_soft', verts=12, bevel=0))
        parts.append(pipe(f'{p}handle{g}', [(gx, -0.11, 0.24), (gx, -0.18, 0.232), (gx, -0.25, 0.215)], [0.013, 0.015, 0.02], 'wood_dark', 54))
        parts += mug(f'{p}cup{g}', gx, -0.08, 0.052)
    for i in range(3 * groups):
        cx = -W / 2 + 0.085 + i * (W - 0.17) / max(1, 3 * groups - 1)
        parts.append(lathe(f'{p}stack{i}', [(0.024, 0), (0.036, 0.05), (0.032, 0.05), (0.02, 0.012), (0.001, 0.012)], (cx, 0.05 + 0.04 * (-1) ** i, 0.434), ['mug', 'fabric_teal', 'mug'][i % 3], steps=8))
    settle(squash(parts, s, s, s), x, y, z)
    if led:
        place([box(led, (0.025, 0.01, 0.025), (-W / 2 * s + 0.07 * s, -0.163 * s, z + 0.352 * s), 'led_amber', bevel=0)], x, y, 0)
    return parts


def grinder(p, x, y, z, s=1.0, body='plastic_charcoal'):
    parts = [
        slab(f'{p}base', 0.15, 0.2, 0.03, 0.05, (0, 0, 0.015), body, bevel=0.008),
        lathe(f'{p}body', [(0.05, 0.03), (0.052, 0.12), (0.07, 0.16), (0.072, 0.25), (0.05, 0.275)], (0, 0.02, 0), body, steps=12),
        lathe(f'{p}beans', [(0.04, 0.275), (0.06, 0.34)], (0, 0.02, 0), 'coffee', steps=12),
        lathe(f'{p}hopper', [(0.061, 0.34), (0.074, 0.395), (0.06, 0.41), (0.001, 0.415)], (0, 0.02, 0), 'glass_frame', steps=12),
        cyl(f'{p}spout', 0.016, 0.06, (0, -0.06, 0.18), 'metal_soft', verts=8, bevel=0, rot=(1.0, 0, 0)),
    ]
    return settle(squash(parts, s, s, s), x, y, z)
