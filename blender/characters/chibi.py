"""Chibi character part kit, sculpted as blended solids (blender/lib/sculpt.py). Every part is its own
object whose origin is its pivot, so the game assembles and animates them with plain transforms:

  head (neck pivot at origin, head centre at z = HC), eyes, eye_shine, mouth_smile, mouth_flat,
  mouth_frown, blush, hair_0..12, hair_6_hp, acc_glasses, acc_headphones, acc_beanie, acc_cap
  torso_0..2 (waist pivot), lanyard, badge
  role_engineer (hood), role_engineer_tucked, role_designer (scarf), role_marketer (blazer),
  role_support (headset), role_security (vest), role_sales (jacket and gold tie)
  arm (shoulder pivot), hand (wrist pivot), leg (hip pivot), shoe (ankle pivot), mug

  blender -b -P blender/characters/chibi.py -- --out public/models/chibi.glb
      an --out ending in _low.glb writes the lighter kit Low quality loads
      [--detail 0.5]          the share of the triangle targets to keep
      [--only head,hair_1]    a partial kit for looking at a few parts; the full kit is not checked

Height is about 1.0 m and the head is about 45% of it. Front faces -Y.
Placeholder materials: skin_1 (head, hand), pal_hair (hair_*), pal_shirt (torso, arm), pal_pants
(leg, hips), pal_role (lanyard, role accents); the game swaps them per character.

The head is wide with full cheeks and a large face area. The game draws the face itself (face.js) on
the front of the head part, so the eyes, mouth and blush parts here only mark positions.
"""
import os
import sys
import math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import sculpt
from sculpt import *
import bpy
import numpy as np

reset()
A = args()
ONLY = set(A[A.index('--only') + 1].split(',')) if '--only' in A else None
want = lambda n: ONLY is None or n in ONLY
if '--detail' not in sys.argv:                # the triangle targets below are for close-up renders
    sculpt.DETAIL = 0.33 if out_path().endswith('_low.glb') else 0.5

HC = 0.22                                     # head centre above the neck pivot
TORSO_H = 0.30
LEG_L = 0.25
ARM_L = 0.2


def pmat(name, hexv):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    rgb = [((int(hexv[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5)]
    m.diffuse_color = (*rgb, 1)
    return m


HAIR, SHIRT = pmat('pal_hair', '#4a3222'), pmat('pal_shirt', '#4f8cff')
PANTS, ROLE = pmat('pal_pants', '#2e3440'), pmat('pal_role', '#4f8cff')
SKIN = mat('skin_1')


def at_head(o):
    """Head parts are sculpted around the head centre and hung from the neck pivot."""
    o.location.z += HC
    return o


# ---------------------------------------------------------------- head
SKULL = [ellipsoid((0, 0.0, 0.012), (0.218, 0.2, 0.196), n=2.35),
         ellipsoid((0, -0.018, -0.07), (0.196, 0.178, 0.128), n=2.2)]
CHEEK = 0.07                                  # how softly the jaw joins the skull
EAR = (0.218, 0.012, -0.03)


def skull_d(p):
    return smin(SKULL[0](p), SKULL[1](p), CHEEK)


def direction(az, el):
    """Unit direction: az 0 faces the viewer (-Y), positive az turns to +X; el is up."""
    a, e = math.radians(az), math.radians(el)
    return V(math.cos(e) * math.sin(a), -math.cos(e) * math.cos(a), math.sin(e))


def on_head(d, lift=0.0):
    """The point `lift` above the skull along direction d."""
    d = V(*d)
    lo, hi = 0.1, 0.4
    for _ in range(26):
        mid = (lo + hi) / 2
        if float(skull_d((d * mid)[None])[0]) < 0:
            lo = mid
        else:
            hi = mid
    return d * (lo + lift)


if want('head'):
    F = Field((-0.27, -0.26, -0.25), (0.27, 0.24, 0.24), 0.0042)
    for i, s in enumerate(SKULL):
        F.add(s, CHEEK if i else 0)
    for sx in (-1, 1):
        F.add(ellipsoid((sx * EAR[0], EAR[1], EAR[2]), (0.02, 0.032, 0.042), rot(0, 0, sx * 18)), 0.012)
        F.cut(ellipsoid((sx * (EAR[0] + 0.018), EAR[1] - 0.016, EAR[2] + 0.004), (0.01, 0.014, 0.022)), 0.008)
    nose = on_head(direction(0, -9))
    F.add(ellipsoid(tuple(nose + V(0, 0.004, 0)), (0.017, 0.016, 0.013)), 0.014)
    F.add(tube([(0, 0.012, -0.12), (0, 0.012, -0.245)], [0.055, 0.058]), 0.03)
    at_head(F.mesh('head', 1300, SKIN))

# ---------------------------------------------------------------- hair
RND = np.random.RandomState(7)
GOLDEN = math.pi * (3 - math.sqrt(5))


class Hair:
    """A cap that follows the skull down to a hairline, plus locks laid over it."""

    def __init__(self, line, thick=0.022, lo=(-0.36, -0.34, -0.42), hi=(0.36, 0.44, 0.42), voxel=0.0047):
        self.F = Field(lo, hi, voxel)
        self.thick = thick
        if line:
            az, z = zip(*line)

            def cap(p):
                a = np.degrees(np.abs(np.arctan2(p[..., 0], -p[..., 1])))
                edge = np.interp(a, az, z).astype(np.float32) - p[..., 2]
                return smax(skull_d(p) - thick, edge * 0.8, 0.024)
            cap.box = (V(-0.27, -0.27, -0.27), V(0.27, 0.27, 0.27))
            self.F.add(cap)

    def path(self, a, b, lift, n=8, bend=0.0):
        d0, d1 = direction(*a), direction(*b)
        w = math.acos(max(-1, min(1, float(d0 @ d1))))
        side = np.cross(d0, d1)
        side = side / max(float(np.linalg.norm(side)), 1e-6)
        pts, nrm = [], []
        for i in range(n):
            u = i / (n - 1)
            d = (math.sin((1 - u) * w) * d0 + math.sin(u * w) * d1) / max(math.sin(w), 1e-6) if w > 1e-3 else d0
            d = d + side * bend * math.sin(math.pi * u)
            d = d / np.linalg.norm(d)
            pts.append(on_head(d, float(np.interp(u, np.linspace(0, 1, len(lift)), lift))))
            nrm.append(d)
        return pts, nrm

    def lock(self, a, b, w=0.05, t=0.02, lift=(0.012, 0.024, 0.012), tip=0.22, root=0.6, bend=0.0, k=0.006, n=8):
        """A strand over the skull from (az, el) to (az, el), pointed at the tip."""
        pts, nrm = self.path(a, b, lift, n, bend)
        return self.strand(pts, nrm, w, t, tip, root, k)

    def strand(self, pts, nrm, w=0.05, t=0.02, tip=0.22, root=0.6, k=0.006):
        n = len(pts)
        prof = [float(np.interp(i / (n - 1), [0, 0.4, 0.75, 1], [root, 1, 0.82, tip])) for i in range(n)]
        thick = [t * float(np.interp(i / (n - 1), [0, 0.4, 1], [0.8, 1, max(0.35, tip)])) for i in range(n)]
        self.F.add(tube(pts, [w * q for q in prof], 0.004, thick, nrm), k)
        return self

    def free(self, pts, radii, k=0.008):
        self.F.add(tube(pts, radii, 0.01), k)
        return self

    def blob(self, c, s, k=0.01, r=None, n=2.0):
        self.F.add(ellipsoid(c, s, r, n), k)
        return self

    def done(self, name, tris=1700):
        # Nothing shows inside the head, so hair there is dropped before the triangles are spent.
        self.F.cut(lambda p: skull_d(p) + 0.012, 0.0)
        return at_head(self.F.mesh(name, tris, HAIR, soft=1.0))


# Hairlines: (degrees round from the front, height above the head centre). Behind the ear, from about
# 118 degrees, the line stays below the nape so no bare skull shows from behind (hair-cover.test.js).
FRONT = 0.118
SHORT = [(0, FRONT), (38, FRONT - 0.01), (58, 0.05), (72, -0.035), (84, -0.045), (96, 0.0), (106, -0.03), (117, -0.13), (180, -0.145)]
FULL = [(0, FRONT), (36, FRONT - 0.015), (52, 0.05), (66, -0.05), (100, -0.12), (180, -0.17)]
SWEPT = [(0, FRONT + 0.02), (40, FRONT + 0.005), (62, 0.07), (78, 0.0), (92, 0.0), (106, -0.04), (117, -0.13), (180, -0.155)]


def back_locks(h, n=7, low=-34, w=0.06, spread=78, t=0.016, el0=58):
    """Locks falling from the crown over the back and sides of the head."""
    for i in range(n):
        s = -1 + 2 * i / (n - 1)
        h.lock((180 + s * 40, el0), (180 + s * spread, low + 9 * abs(s) + RND.uniform(-3, 3)), w, t, (0.012, 0.02, 0.01), tip=0.3)


def hair_0():                                 # short textured crop, side parting
    h = Hair(SHORT, 0.018)
    back_locks(h, 7, -26, 0.055, 80)
    for a, b, w in [((60, 66), (58, 18), 0.05), ((-70, 70), (-62, 14), 0.05), ((95, 62), (84, 8), 0.05), ((-100, 62), (-88, 8), 0.05)]:
        h.lock(a, b, w, 0.018, (0.014, 0.022, 0.008))
    for i, (az, end, w) in enumerate([(38, -8, 0.05), (30, -26, 0.052), (18, -44, 0.05), (44, 14, 0.044)]):
        h.lock((az + 26, 72 - i * 5), (end, 36 - i * 2), w, 0.024, (0.02, 0.046, 0.022), bend=0.1, tip=0.3)
    h.lock((40, 60), (62, 24), 0.04, 0.02, (0.02, 0.028, 0.012))
    h.done('hair_0')


def hair_1():                                 # bob with a full fringe, ends turned in
    h = Hair(FULL, 0.024)
    h.blob((0, 0.02, 0.17), (0.15, 0.15, 0.085), 0.02)         # fills the crown where the locks start
    for i in range(11):
        az = 52 + i * 25.6
        d = direction(az, 0)
        top = on_head(direction(az, 52), 0.018)
        mid = on_head(direction(az, 4), 0.034)
        end = V(d[0] * 0.206, d[1] * 0.2, -0.19)
        tip = V(d[0] * 0.17, d[1] * 0.165, -0.215)
        low = mid * 0.5 + end * 0.5 + d * 0.016
        h.strand([top, mid, low, end, tip], [direction(az, 40), d, d, d, d], 0.064, 0.026, 0.5, 0.7)
    for az in (-40, -21, -2, 17, 36):
        h.lock((az * 0.5, 74), (az, 23 - abs(az) * 0.12), 0.05, 0.022, (0.014, 0.034, 0.018), tip=0.55)
    h.done('hair_1', 1800)


def hair_2():                                 # long, centre parting, falling past the shoulders
    h = Hair([(0, FRONT + 0.02), (30, FRONT), (52, 0.06), (66, -0.02), (80, -0.1), (100, -0.14), (180, -0.17)], 0.026)

    def fall(p):
        # One smooth sheet from the back of the head to between the shoulders, fluted into broad even
        # locks that deepen on the way down and end in a scalloped hem.
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        ks = [-0.34, -0.2, -0.06, 0.1]
        rx = np.interp(z, ks, [0.16, 0.205, 0.246, 0.25]).astype(np.float32)
        ry = np.interp(z, ks, [0.06, 0.1, 0.2, 0.226]).astype(np.float32)
        cy = np.interp(z, ks, [0.11, 0.1, 0.03, 0.008]).astype(np.float32)
        a = np.arctan2(x, y - cy)             # 0 straight back
        flute = np.cos(a * 9)
        d = (np.sqrt((x / rx) ** 2 + ((y - cy) / ry) ** 2) - 1) * np.minimum(rx, ry)
        d = d - 0.009 * flute * np.clip((0.16 - z) / 0.3, 0, 1)
        hem = -0.325 + 0.022 * (1 - flute) + 0.03 * a * a
        return smax(smax(d, hem - z, 0.02), smax(z - 0.12, -0.01 - y, 0.0), 0.03)
    fall.box = (V(-0.29, -0.05, -0.36), V(0.29, 0.27, 0.16))
    h.F.add(fall, 0.02)
    for sx in (-1, 1):                        # from a centre parting off the face, then down in front of the shoulder
        h.lock((sx * 9, 70), (sx * 60, 22), 0.06, 0.024, (0.018, 0.034, 0.02), tip=0.6, root=0.75, bend=sx * -0.1, k=0.005)
        h.lock((sx * 22, 74), (sx * 84, 6), 0.07, 0.024, (0.018, 0.032, 0.024), tip=0.7, root=0.75, bend=sx * -0.06, k=0.006)
        e = direction(sx * 96, 0)
        h.strand([on_head(direction(sx * 92, 24), 0.022), on_head(direction(sx * 98, -10), 0.028), V(sx * 0.224, 0.025, -0.19), V(sx * 0.206, 0.0, -0.28)],
                 [e, e, e, e], 0.056, 0.028, 0.4, 0.75, 0.008)
    h.done('hair_2', 2400)


def pulled(h, to, n=13, w=0.05):
    """Hair combed back from the hairline to a tie at direction `to`."""
    for i in range(n):
        az = -150 + 300 * i / (n - 1)
        el = float(np.interp(abs(az), [0, 40, 75, 100, 150], [33, 28, 6, -10, -28]))
        h.lock((az, el), to, w, 0.016, (0.006, 0.02, 0.016), tip=0.45, root=0.8, k=0.004)


def hair_3():                                 # high ponytail with loose front strands
    h = Hair(SWEPT, 0.018)
    pulled(h, (180, 40))
    h.blob((0, 0.19, 0.155), (0.05, 0.05, 0.05), 0.01)
    h.F.add(torus((0, 0.212, 0.172), 0.034, 0.015, rot(-48, 0, 0)), 0.003)
    for dx, end, w in [(0, 0.0, 0.062), (0.04, 0.05, 0.048), (-0.04, -0.05, 0.048)]:
        h.strand([V(dx * 0.3, 0.2, 0.165), V(dx * 0.8, 0.275, 0.2), V(dx * 1.2, 0.335, 0.11), V(dx * 1.1, 0.325, -0.02), V(end, 0.35, -0.13)],
                 [V(0, -0.4, 1), V(0, 0.6, 0.8), V(0, 1, 0.1), V(0, 1, 0), V(0, 1, 0)], w, 0.04, 0.2, 0.62)
    for sx in (-1, 1):
        h.lock((sx * 14, 58), (sx * 52, 2), 0.026, 0.014, (0.012, 0.034, 0.022), tip=0.2, bend=sx * -0.1)
    h.done('hair_3', 1900)


def hair_4():                                 # messy, tips kicked up
    h = Hair(SHORT, 0.018)
    back_locks(h, 7, -24, 0.055, 80)
    for a, b, lift, w in [((10, 74), (-14, 40), 0.06, 0.05), ((40, 70), (26, 38), 0.055, 0.05), ((-40, 74), (-40, 36), 0.055, 0.05),
                          ((80, 70), (66, 30), 0.055, 0.05), ((-90, 70), (-72, 28), 0.055, 0.05), ((130, 74), (108, 34), 0.05, 0.05),
                          ((-140, 74), (-112, 34), 0.05, 0.05), ((180, 78), (150, 40), 0.05, 0.05), ((180, 80), (-158, 40), 0.05, 0.05),
                          ((60, 88), (6, 66), 0.075, 0.05), ((-120, 88), (-60, 64), 0.07, 0.048), ((120, 88), (100, 62), 0.07, 0.048)]:
        h.lock(a, b, w, 0.028, (0.012, lift * 0.6, lift), tip=0.12, root=0.8)
    h.done('hair_4')


def hair_5():                                 # top bun, wound
    h = Hair(SWEPT, 0.014)
    pulled(h, (180, 72))
    h.blob((0, 0.075, 0.262), (0.082, 0.08, 0.066), 0.004)
    for i in range(3):
        h.F.add(torus((0, 0.075, 0.236 + i * 0.026), 0.064 - i * 0.016, 0.026, rot(8 * (-1) ** i, 6, 0)), 0.003)
    for sx in (-1, 1):
        h.lock((sx * 50, 30), (sx * 62, -20), 0.018, 0.012, (0.012, 0.026, 0.018), tip=0.2)
    h.done('hair_5')


def curls(name, pressed=False):               # loose round curls; pressed leaves room for a headphone band
    h = Hair(SHORT, 0.03)
    pts = []
    for i in range(74):
        z = 1 - (i + 0.5) / 74 * 1.5
        az, el = math.degrees(i * GOLDEN) % 360 - 180, math.degrees(math.asin(z))
        lim = float(np.interp(abs(az), [0, 40, 60, 80, 110, 180], [36, 32, 14, -14, -26, -36]))
        if el < lim:
            continue
        if pressed and abs(on_head(direction(az, el))[1]) < 0.05:
            continue
        pts.append((az, el))
    for i, (az, el) in enumerate(pts):
        r = 0.044 + 0.012 * ((i * 37) % 10) / 10
        flat = 0.4 if pressed and abs(on_head(direction(az, el))[1]) < 0.11 else 1
        h.blob(tuple(on_head(direction(az, el), 0.03 * flat)), (r, r, r * 0.95), 0.007)
    h.done(name, 2000)


def hair_7():                                 # tall swept quiff, short sides
    h = Hair([(0, FRONT + 0.03), (36, FRONT + 0.012)] + SHORT[2:], 0.016)
    # A smooth bed the strands sink into behind the crown, so from behind it is one swept shape.
    h.F.add(ellipsoid((0, 0.02, 0.15), (0.165, 0.165, 0.105), n=2.2), 0.04)
    h.F.add(ellipsoid((-0.01, -0.07, 0.18), (0.155, 0.1, 0.085), n=2.2), 0.03)
    for i, az in enumerate([-38, -25, -12, 1, 14, 27, 40]):
        d = direction(az, 38)
        p = on_head(d, 0.004)
        swell = 1 - abs(i - 3.6) / 7
        up = p + V(-0.004, -0.036 * swell, 0.052)
        top = on_head(direction(az * 0.75 - 12, 60), 0.02 + 0.08 * swell)
        over = on_head(direction(180 - az * 0.9, 82), 0.056)
        back = on_head(direction(180 - az * 0.8, 58), 0.018)
        h.strand([p, up, top, over, back], [V(0, -1, 0.2), V(0, -1, 0.5), V(0, -0.3, 1), V(0, 0.3, 1), V(0, 0.7, 1)], 0.044, 0.028, 0.5, 0.7, 0.014)
    h.done('hair_7', 1900)


def hair_8():                                 # round afro, set back so the brow stays clear from above
    h = Hair(None, lo=(-0.4, -0.36, -0.3), hi=(0.4, 0.44, 0.46), voxel=0.005)
    h.blob((0, 0.055, 0.06), (0.314, 0.272, 0.285), n=2.2)
    for i in range(230):
        z = 1 - (i + 0.5) / 230 * 1.62
        r = math.sqrt(max(0, 1 - z * z))
        c = V(0.302 * r * math.cos(i * GOLDEN), 0.055 + 0.26 * r * math.sin(i * GOLDEN), 0.06 + 0.273 * z)
        h.blob(tuple(c), (0.03,) * 3, 0.012)

    def face(p):                              # open the front for the face
        q = p - V(0, -0.3, -0.1)
        return length(q / V(0.215, 0.27, 0.255)) * 0.2 - 0.2
    h.F.cut(face, 0.03)
    h.F.cut(lambda p: p[..., 2] + 0.17, 0.05)
    h.done('hair_8', 2300)


def hair_9():                                 # two buns and a parted fringe
    h = Hair(FULL[:3] + [(70, 0.0), (96, -0.02), (117, -0.13), (180, -0.155)], 0.016)
    for i in range(9):
        s = -1 + 2 * i / 8
        h.lock((180 + s * 70, -26 + 12 * abs(s)), (180 + s * 62 if abs(s) > 0.1 else 178, 50), 0.05, 0.014, (0.006, 0.016, 0.014), tip=0.5, root=0.8)
    for sx in (-1, 1):
        c = V(sx * 0.135, 0.045, 0.21)
        h.blob(tuple(c), (0.075, 0.075, 0.07), 0.004)
        for j in range(2):
            h.F.add(torus(tuple(c + V(sx * 0.012 * j, 0, 0.012 + j * 0.026)), 0.052 - j * 0.02, 0.026, rot(0, sx * 24, 0)), 0.003)
        for az, el, w in [(12, 29, 0.045), (32, 22, 0.046), (52, 4, 0.036)]:
            h.lock((sx * 3, 70), (sx * az, el), w, 0.022, (0.014, 0.034, 0.018), tip=0.35, bend=sx * -0.05)
    h.done('hair_9', 1900)


def hair_10():                                # a broad crest, sides shaved
    h = Hair(None)
    h.free([on_head(direction(0, 24), 0.0)] + [on_head(direction(0, e), 0.03) for e in (45, 70)] + [on_head(direction(180, e), 0.03) for e in (85, 55, 25)] + [on_head(direction(180, -14), 0.0)], [0.026, 0.036, 0.038, 0.038, 0.036, 0.032, 0.024])
    for i in range(16):
        el = 26 + i * 12.2
        az, e = (0, el) if el <= 90 else (180, 180 - el)
        d = direction(az, e)
        b = on_head(d, -0.012)
        ht = float(np.interp(i, [0, 3, 8, 15], [0.08, 0.135, 0.12, 0.05]))
        back = V(0, 0.06, 0.0)
        for sx in (-1, 0, 1):
            o = V(sx * 0.026, 0, -0.004 * abs(sx))
            h.strand([b + o, b + o * 1.1 + d * ht * 0.55 + back * 0.3, b + o * 0.7 + d * ht * (1 - 0.18 * abs(sx)) + back], [V(1, 0, 0)] * 3, 0.036, 0.026, 0.18, 0.9, 0.004)
    h.done('hair_10', 1700)


def hair_11():                                # buzz cut with a crisp hairline
    Hair(SHORT, 0.009).done('hair_11', 900)


def hair_12():                                # braids over the shoulders
    h = Hair(FULL[:3] + [(66, -0.02), (96, -0.08), (120, -0.12), (180, -0.15)], 0.018)
    for i in range(8):
        sx = -1 if i < 4 else 1
        h.lock((180 - sx * 4, 66 - 26 * (i % 4)), (sx * 104, -20 - 4 * (i % 4)), 0.05, 0.016, (0.012, 0.02, 0.012), tip=0.5)
    for sx in (-1, 1):
        p = V(sx * 0.212, 0.03, -0.075)
        for j in range(5):
            r = 0.044 - j * 0.0035
            c = p + V(sx * (0.012 + 0.006 * (j % 2)), -0.018 * j, -0.05 * j)
            h.blob(tuple(c + V(0.014, 0, 0)), (r * 0.72, r * 0.9, r), 0.003, rot(0, 28, 0))
            h.blob(tuple(c - V(0.014, 0, 0)), (r * 0.72, r * 0.9, r), 0.003, rot(0, -28, 0))
        h.free([p + V(sx * 0.014, -0.085, -0.235), p + V(sx * 0.016, -0.1, -0.285)], [0.024, 0.01], 0.004)
        for az, el, w in [(10, 27, 0.045), (30, 20, 0.046)]:
            h.lock((sx * 3, 70), (sx * az, el), w, 0.022, (0.014, 0.036, 0.018), tip=0.45, bend=sx * -0.05)
    h.done('hair_12', 2000)


STYLES = [hair_0, hair_1, hair_2, hair_3, hair_4, hair_5, hair_7, hair_8, hair_9, hair_10, hair_11, hair_12]
for style in STYLES:
    if want(style.__name__):
        style()
if want('hair_6'):
    curls('hair_6')
if want('hair_6_hp'):
    curls('hair_6_hp', pressed=True)

# ---------------------------------------------------------------- body
T = TORSO_H
WAIST = [(0.112, 0.082), (0.13, 0.092), (0.158, 0.112)]
CHEST = [(0.124, 0.09), (0.144, 0.1), (0.174, 0.12)]
SHOULDER = [0.148, 0.166, 0.194]              # shoulder pivots, out from the spine; character.js has the same


def torso_shape(i, grow=0.0):
    w, c = WAIST[i], CHEST[i]

    def f(p):
        u = np.clip(p[..., 2] / T, 0, 1)
        # Half-width and depth by height: a hem, a slight waist, a chest, then sloping shoulders.
        ks = [0, 0.12, 0.35, 0.68, 0.86, 1.0]
        rx = np.interp(u, ks, [w[0] + 0.006, w[0], w[0] - 0.002, c[0], c[0] - 0.012, 0.062]).astype(np.float32) + grow
        ry = np.interp(u, ks, [w[1] + 0.006, w[1], w[1], c[1], c[1] - 0.012, 0.056]).astype(np.float32) + grow
        x, y = np.abs(p[..., 0]), np.abs(p[..., 1])
        n = 2.5
        g = ((x / rx) ** n + (y / ry) ** n) ** (1 / n)
        side = (g - 1) * np.minimum(rx, ry) * 0.86
        d = smax(side, np.maximum(-p[..., 2] - 0.004, p[..., 2] - T - 0.004 - grow), 0.012)
        q = np.stack([(x - SHOULDER[i] + 0.014) / 0.05, p[..., 1] / 0.05, (p[..., 2] - T + 0.062) / 0.052], axis=-1)
        return smin(d, (np.sqrt(np.sum(q * q, axis=-1)) - 1) * 0.05 - grow, 0.045)
    m = V(max(c[0], SHOULDER[i] + 0.036) + grow + 0.05, c[1] + grow + 0.05, 0)
    f.box = (V(0, 0, -0.03) - m, V(0, 0, T + 0.04) + m)
    return f


BODY = ((-0.25, -0.22, -0.06), (0.25, 0.24, T + 0.12))
for i in range(3):
    if want(f'torso_{i}'):
        F = Field(*BODY, 0.0045)
        F.add(torso_shape(i))
        F.add(torus((0, 0, 0.012), WAIST[i][0], 0.009, sx=1.0, sy=WAIST[i][1] / WAIST[i][0], flat=1.5), 0.006)     # hem
        F.add(torus((0, -0.004, T - 0.004), 0.066, 0.013, rot(10, 0, 0), 1.0, 0.95), 0.004)                        # neckband
        top = F.mesh(f'torso_{i}_top', 760, SHIRT)
        H = Field((-0.22, -0.18, -0.1), (0.22, 0.18, 0.08), 0.0045)
        H.add(ellipsoid((0, 0, 0.0), (WAIST[i][0] - 0.004, WAIST[i][1] - 0.004, 0.052), n=2.5))
        for sx in (-1, 1):
            H.add(ellipsoid((sx * 0.075 * (0.85 + i * 0.12), 0, -0.03), (0.062, 0.064, 0.05)), 0.03)
        hips = H.mesh(f'torso_{i}_hips', 260, PANTS)
        join([top, hips], f'torso_{i}')

if want('arm'):
    F = Field((-0.09, -0.09, -ARM_L - 0.05), (0.09, 0.09, 0.08), 0.0035)
    F.add(tube([(0, 0, -0.004), (0, 0.005, -ARM_L * 0.45), (0, -0.002, -ARM_L + 0.02)], [0.045, 0.042, 0.037]))
    F.add(torus((0, -0.002, -ARM_L + 0.014), 0.033, 0.0115, flat=1.25), 0.005)
    F.mesh('arm', 300, SHIRT)
if want('hand'):
    F = Field((-0.07, -0.09, -0.1), (0.07, 0.07, 0.05), 0.003)
    F.add(ellipsoid((0, 0, -0.036), (0.036, 0.046, 0.05), n=2.3))
    F.add(tube([(0, -0.024, -0.014), (0, -0.05, -0.034), (0, -0.056, -0.052)], [0.017, 0.0165, 0.014]), 0.01)       # thumb
    F.add(tube([(0, 0, 0.012), (0, 0, -0.02)], [0.026, 0.028]), 0.012)                                               # wrist
    F.mesh('hand', 300, SKIN)
if want('leg'):
    F = Field((-0.1, -0.1, -LEG_L - 0.04), (0.1, 0.1, 0.08), 0.0038)
    F.add(tube([(0, 0, 0.0), (0, -0.003, -LEG_L * 0.5), (0, 0, -LEG_L + 0.012)], [0.066, 0.06, 0.054]))
    F.add(torus((0, 0, -LEG_L + 0.014), 0.05, 0.0115, flat=1.7), 0.004)                                             # turn-up
    F.keep(lambda p: -p[..., 2] - LEG_L - 0.004, 0.006)
    F.mesh('leg', 300, PANTS)
if want('shoe'):
    U = Field((-0.09, -0.15, -0.09), (0.09, 0.09, 0.05), 0.0032)
    U.add(ellipsoid((0, -0.052, -0.03), (0.05, 0.066, 0.032), n=2.4))
    U.add(ellipsoid((0, 0.012, -0.018), (0.046, 0.05, 0.04), n=2.4), 0.02)
    U.keep(lambda p: -p[..., 2] - 0.044, 0.004)
    up = U.mesh('shoe_up', 260, mat('plastic_charcoal'))
    S = Field((-0.09, -0.15, -0.09), (0.09, 0.09, 0.05), 0.0032)

    def sole(p):
        q = np.stack([p[..., 0] / 0.056, (p[..., 1] + 0.026) / 0.098], axis=-1)
        g = np.sum(np.abs(q) ** 2.6, axis=-1) ** (1 / 2.6)
        return smax((g - 1) * 0.056, np.abs(p[..., 2] + 0.048) - 0.013, 0.008)
    S.add(sole)
    so = S.mesh('shoe_sole', 160, mat('paper'))
    join([up, so], 'shoe')

if want('mug'):
    lathe('mug', [(0.001, 0), (0.035, 0), (0.04, 0.01), (0.042, 0.08), (0.037, 0.08), (0.034, 0.015), (0.001, 0.015)], (0, 0, 0), 'mug', steps=16)

# ---------------------------------------------------------------- clothes that carry the role colour
B = 1                                         # modelled on the middle build; the game scales the width


def shell(out, inn=0.002):
    a, b = torso_shape(B, out), torso_shape(B, inn)

    def f(p):
        return smax(a(p), -b(p), 0.003)
    f.box = a.box
    return f


def front(depth=0.0):
    return CHEST[B][1] + depth


def hoodie(name, hood):
    F = Field((-0.26, -0.24, -0.04), (0.26, 0.3, T + 0.2), 0.0045)
    F.add(torus((0, 0.004, T + 0.0), 0.088, 0.03, rot(14, 0, 0), 1.05, 0.98, 0.95))
    if hood:
        F.add(ellipsoid((0, 0.125, T - 0.012), (0.115, 0.066, 0.078), rot(-16, 0, 0)), 0.03)
        F.cut(ellipsoid((0, 0.09, T + 0.062), (0.07, 0.045, 0.05)), 0.02)
    a = F.mesh(name + '_h', 620 if hood else 380, ROLE)
    G = Field((-0.2, -0.2, -0.04), (0.2, 0.0, T + 0.1), 0.0038)
    pk = shell(0.012)

    def pocket(p):
        # A kangaroo pocket: wide at the bottom, sloped at the hands.
        x, z = np.abs(p[..., 0]), p[..., 2]
        edge = np.interp(z, [0.03, 0.06, 0.115], [0.098, 0.098, 0.062]).astype(np.float32)
        return smax(smax(pk(p), smax(x - edge, np.abs(z - 0.072) - 0.043, 0.008), 0.006), p[..., 1], 0.0)
    G.add(pocket)
    for sx in (-1, 1):
        G.add(tube([(sx * 0.034, -0.108, T - 0.02), (sx * 0.038, -front(0.012), T - 0.07), (sx * 0.04, -front(0.012), T - 0.12)], [0.0065, 0.0065, 0.008]))
    b = G.mesh(name + '_p', 320, ROLE)
    join([a, b], name)


if want('role_engineer'):
    hoodie('role_engineer', True)
if want('role_engineer_tucked'):
    hoodie('role_engineer_tucked', False)

if want('role_designer'):                     # a wound scarf with two tails
    F = Field((-0.22, -0.26, -0.02), (0.22, 0.22, T + 0.14), 0.0045)
    F.add(torus((0, -0.004, T + 0.004), 0.088, 0.034, rot(8, 4, 0), 1.08, 1.0, 1.05))
    F.add(torus((0, -0.01, T - 0.026), 0.096, 0.03, rot(12, -8, 0), 1.08, 1.0, 1.0), 0.003)
    F.add(ellipsoid((0.045, -0.118, T - 0.02), (0.036, 0.03, 0.036)), 0.004)
    n = [V(0, -1, 0)] * 3
    F.add(tube([(0.048, -0.122, T - 0.04), (0.062, -front(0.03), T - 0.11), (0.066, -front(0.02), T - 0.2)], [0.03, 0.036, 0.04], 0.004, [0.016] * 3, n), 0.004)
    F.add(tube([(0.04, -0.12, T - 0.04), (0.012, -front(0.03), T - 0.09), (0.0, -front(0.024), T - 0.155)], [0.028, 0.033, 0.036], 0.004, [0.015] * 3, n), 0.003)
    F.mesh('role_designer', 900, ROLE)


def blazer(name, extra):
    F = Field((-0.28, -0.22, -0.05), (0.28, 0.22, T + 0.08), 0.0042)
    F.add(shell(0.02))

    def opening(p):                            # a deep V in front, closed at one button, cut away at the hem
        x, z = np.abs(p[..., 0]), p[..., 2]
        w = np.interp(z / T, [-0.1, 0.0, 0.3, 0.4, 1.05], [0.05, 0.034, 0.004, 0.004, 0.078]).astype(np.float32)
        return smax(x - w, p[..., 1] + 0.02, 0.0)
    F.cut(opening, 0.004)
    for sx in (-1, 1):                         # lapels, notched collar
        n = [V(sx * 0.25, -1, 0.1)] * 3
        F.add(tube([(sx * 0.02, -front(0.022), T * 0.42), (sx * 0.05, -front(0.023), T * 0.66), (sx * 0.072, -front(-0.004), T * 0.9)], [0.008, 0.026, 0.02], 0.004, [0.007] * 3, n), 0.002)
    F.add(torus((0, 0.008, T + 0.002), 0.074, 0.016, rot(20, 0, 0), 1.08, 0.95, 1.4), 0.004)
    F.cut(ellipsoid((0, -0.1, T + 0.03), (0.055, 0.06, 0.07)), 0.006)
    j = F.mesh(name + '_j', 1000, ROLE)
    join([j] + extra, name)


if want('role_marketer'):
    blazer('role_marketer', [box('pocket', (0.05, 0.012, 0.024), (0.088, -front(0.018), T * 0.63), 'paper', bevel=0.004, segments=2, rot=(0, 0, math.radians(14)))])
if want('role_sales'):
    G = Field((-0.06, -0.16, 0.02), (0.06, 0.0, T + 0.04), 0.003)
    G.add(ellipsoid((0, -front(0.002), T - 0.05), (0.018, 0.012, 0.018), n=2.6))
    n = [V(0, -1, 0)] * 3
    G.add(tube([(0, -front(0.004), T - 0.065), (0, -front(0.008), T - 0.14), (0, -front(0.004), T - 0.19)], [0.012, 0.024, 0.006], 0.0, [0.007] * 3, n), 0.002)
    blazer('role_sales', [G.mesh('tie', 160, mat('gold'))])

if want('role_security'):
    F = Field((-0.28, -0.22, -0.05), (0.28, 0.22, T + 0.08), 0.0045)
    F.add(shell(0.016))
    F.keep(lambda p: np.abs(p[..., 2] - T * 0.48) - T * 0.42, 0.008)
    F.cut(lambda p: smax(np.abs(p[..., 0]) - np.interp(p[..., 2] / T, [0.55, 1], [0.0, 0.07]).astype(np.float32), p[..., 1], 0.0), 0.006)
    parts = [F.mesh('vest', 700, mat('laminate'))]
    for z, hh in ((0.5, 0.028), (0.26, 0.018)):
        G = Field((-0.24, -0.2, -0.05), (0.24, 0.2, T + 0.08), 0.0045)
        s = shell(0.0195, 0.012)
        G.add(lambda p: smax(s(p), np.abs(p[..., 2] - T * z) - hh, 0.003))
        parts.append(G.mesh(f'stripe{z}', 320, ROLE))
    parts.append(cyl('vest_badge', 0.026, 0.012, (0.075, -front(0.016), T * 0.72), 'gold', verts=6, bevel=0.004, rot=(math.pi / 2, 0, 0)))
    join(parts, 'role_security')

BAND_UP = 1.09                                # headbands rise over the hair on top, so they never sink into it
if want('role_support'):                      # headset, in the head's frame
    def hp_band(p):
        q = p - V(0, 0.01, 0)
        a = np.sqrt(q[..., 0] ** 2 / 1.02 + (q[..., 2] / BAND_UP) ** 2) - 0.258
        return smax(smax(np.abs(a) - 0.011, np.abs(q[..., 1]) - 0.02, 0.006), -q[..., 2] - 0.01, 0.0)
    F = Field((-0.32, -0.28, -0.16), (0.32, 0.12, 0.3), 0.0045)
    F.add(hp_band)
    F.add(tube([(-0.25, -0.02, -0.05), (-0.225, -0.14, -0.1), (-0.12, -0.215, -0.115)], [0.008, 0.007, 0.007], 0.01), 0.004)
    a = F.mesh('hs_band', 420, mat('plastic_charcoal'))
    G = Field((-0.32, -0.28, -0.16), (0.32, 0.12, 0.3), 0.0045)
    for sx in (-1, 1):
        G.add(ellipsoid((sx * 0.243, 0.01, -0.03), (0.03, 0.055, 0.06), n=2.6))
    G.add(ellipsoid((-0.11, -0.22, -0.115), (0.024, 0.017, 0.017)))
    b = G.mesh('hs_cups', 420, ROLE)
    at_head(join([a, b], 'role_support'))

# ---------------------------------------------------------------- lanyard, headwear, glasses
if want('lanyard'):
    F = Field((-0.16, -0.18, T - 0.2), (0.16, 0.12, T + 0.04), 0.0036)
    for sx in (-1, 1):
        n = [V(0, -1, 0.2)] * 3
        F.add(tube([(sx * 0.07, -0.02, T + 0.004), (sx * 0.052, -front(-0.004), T - 0.045), (sx * 0.006, -front(0.006), T - 0.105)], [0.0085] * 3, 0.0, [0.005] * 3, n))
    F.mesh('lanyard', 220, ROLE)
if want('badge'):
    box('badge', (0.058, 0.01, 0.074), (0, -front(0.008), T - 0.142), 'paper', bevel=0.004, segments=2)

EX, EZ = 0.088, 0.0                           # eye centres as the glasses frame them
if want('acc_glasses'):
    F = Field((-0.27, -0.27, -0.09), (0.27, 0.06, 0.09), 0.0032)
    r = 0.062
    for sx in (-1, 1):
        c = on_head(direction(sx * math.degrees(math.atan2(EX, 0.2)), math.degrees(math.atan2(EZ, 0.2))), 0.016)
        F.add(torus(tuple(c), r, 0.0068, rot(90, 0, sx * 20), 1.0, 0.92))
        F.add(tube([tuple(c + V(sx * r * 0.95, 0.02, 0.012)), (sx * 0.232, -0.06, 0.01), (sx * 0.236, 0.005, 0.0)], [0.0055] * 3))
    f0 = on_head(direction(0, 4), 0.018)
    F.add(tube([(-EX + r, float(f0[1]) + 0.004, EZ + 0.012), (0, float(f0[1]), EZ + 0.02), (EX - r, float(f0[1]) + 0.004, EZ + 0.012)], [0.0055] * 3))
    at_head(F.mesh('acc_glasses', 620, mat('plastic_charcoal')))
if want('acc_headphones'):
    F = Field((-0.33, -0.12, -0.13), (0.33, 0.14, 0.32), 0.0045)

    def band(p):
        a = np.sqrt(p[..., 0] ** 2 / 1.1 + (p[..., 2] / BAND_UP) ** 2) - 0.25
        return smax(smax(np.abs(a) - 0.012, np.abs(p[..., 1] - 0.01) - 0.026, 0.01), -p[..., 2], 0.0)
    F.add(band)
    a = F.mesh('hp_band', 420, mat('plastic_charcoal'))
    G = Field((-0.33, -0.12, -0.13), (0.33, 0.14, 0.32), 0.0045)
    for sx in (-1, 1):
        G.add(ellipsoid((sx * 0.25, 0.01, -0.02), (0.036, 0.066, 0.072), n=2.7))
        G.add(torus((sx * 0.236, 0.01, -0.02), 0.05, 0.017, rot(0, 90, 0), 1.1, 1.0), 0.003)
    b = G.mesh('hp_cups', 520, mat('fabric_slate'))
    at_head(join([a, b], 'acc_headphones'))
if want('acc_beanie'):
    line = FRONT + 0.016                      # pushed back, so brows and eyes show from above
    F = Field((-0.3, -0.29, -0.16), (0.3, 0.3, 0.36), 0.0045)

    def dome(p):
        a = np.arctan2(p[..., 0], -p[..., 1])
        rib = 0.0045 * np.cos(a * 22) * np.clip((0.27 - p[..., 2]) * 8, 0, 1)
        s = ellipsoid((0, 0.008, 0.03), (0.244, 0.232, 0.246), n=2.2)(p)
        tilt = p[..., 2] - line + np.clip(p[..., 1] + 0.1, 0, 0.3) * 0.3
        return smax(s - rib, -tilt, 0.006)
    F.add(dome)
    a = F.mesh('bn', 1000, mat('fabric_terracotta'), soft=0.9)
    G = Field((-0.3, -0.29, -0.16), (0.3, 0.3, 0.36), 0.0045)

    def cuff(p):
        s = ellipsoid((0, 0.008, 0.03), (0.256, 0.244, 0.256), n=2.2)(p)
        z = p[..., 2] - line + np.clip(p[..., 1] + 0.1, 0, 0.3) * 0.3
        return smax(smax(s, -s - 0.03, 0.0), np.abs(z - 0.026) - 0.032, 0.014)
    G.add(cuff)
    b = G.mesh('bn_cuff', 560, mat('fabric_mustard'))
    P = Field((-0.09, -0.09, 0.2), (0.09, 0.11, 0.4), 0.004)
    for i in range(26):
        z = 1 - (i + 0.5) / 13
        q = math.sqrt(max(0, 1 - z * z))
        P.add(ellipsoid((0.036 * q * math.cos(i * GOLDEN), 0.012 + 0.036 * q * math.sin(i * GOLDEN), 0.302 + 0.034 * z), (0.02,) * 3), 0.006)
    P.add(ellipsoid((0, 0.012, 0.302), (0.042,) * 3), 0.006)
    c = P.mesh('bn_pom', 320, mat('paper'))
    at_head(join([a, b, c], 'acc_beanie'))
if want('acc_cap'):
    line = FRONT + 0.03                       # high, with a short bill tipped up: from above the eyes still show
    F = Field((-0.3, -0.29, -0.16), (0.3, 0.3, 0.32), 0.0045)

    def crown(p):
        a = np.degrees(np.arctan2(p[..., 0], -p[..., 1]))
        groove = 0.004 * np.exp(-((((a + 30) % 60) - 30) / 3.0) ** 2)
        s = ellipsoid((0, 0.008, 0.02), (0.24, 0.23, 0.232), n=2.15)(p)
        tilt = p[..., 2] - line + np.clip(np.abs(p[..., 0]) - 0.05, 0, 0.2) * 0.32 + np.clip(p[..., 1], 0, 0.3) * 0.12
        return smax(s + groove, -tilt, 0.008)
    F.add(crown)
    F.add(ellipsoid((0, 0.008, 0.252), (0.02, 0.02, 0.012)), 0.003)
    a = F.mesh('cp', 900, mat('fabric_teal'))
    G = Field((-0.24, -0.42, -0.02), (0.24, -0.08, 0.16), 0.004)

    def bill(p):
        x, y = p[..., 0] / 0.165, (p[..., 1] + 0.14) / 0.135
        g = (np.abs(x) ** 2.3 + np.abs(y) ** 2.3) ** (1 / 2.3)
        z = line + 0.004 - (p[..., 1] + 0.2) * 0.22 - (p[..., 0] ** 2) * 1.3
        return smax((g - 1) * 0.16, np.abs(p[..., 2] - z) - 0.0075, 0.008)
    G.add(bill)
    G.cut(lambda p: skull_d(p) - 0.004, 0.002)
    b = G.mesh('cp_bill', 380, mat('fabric_teal'))
    at_head(join([a, b], 'acc_cap'))

# ---------------------------------------------------------------- parts the game only reads positions from
if want('eyes'):
    def at_face(x, z, out):
        d = V(x, -0.2, z)
        return on_head(d / np.linalg.norm(d), out)
    es, sh = [], []
    for sx in (-1, 1):
        c = at_face(sx * EX, EZ, -0.003)
        es.append(uvsphere(f'e{sx}', 1.0, (float(c[0]), float(c[1]), HC + EZ), 'eye', seg=10, rings=5, scale=(0.034, 0.009, 0.05)))
        sh.append(uvsphere(f's{sx}', 1.0, (float(c[0]) + 0.011, float(c[1]) - 0.01, HC + EZ + 0.016), 'paper', seg=6, rings=4, scale=(0.012, 0.006, 0.014)))
    join(es, 'eyes')
    join(sh, 'eye_shine')
    for n in ('mouth_smile', 'mouth_flat', 'mouth_frown'):
        c = at_face(0, -0.07, 0.002)
        box(n, (0.046, 0.014, 0.012), (0, float(c[1]), HC - 0.07), 'eye', bevel=0, segments=1)
    bl = []
    for sx in (-1, 1):
        c = at_face(sx * 0.12, -0.06, 0.002)
        bl.append(uvsphere(f'b{sx}', 1.0, (float(c[0]), float(c[1]), HC - 0.06), 'blush', seg=8, rings=4, scale=(0.036, 0.003, 0.021)))
    join(bl, 'blush')

if ONLY is None:
    require_parts(['head', 'eyes', 'eye_shine', 'mouth_smile', 'mouth_flat', 'mouth_frown', 'blush',
                   *[f'hair_{i}' for i in range(13)], 'hair_6_hp', 'acc_glasses', 'acc_headphones', 'acc_beanie', 'acc_cap',
                   'torso_0', 'torso_1', 'torso_2', 'lanyard', 'badge', 'arm', 'hand', 'leg', 'shoe', 'mug',
                   *[f'role_{r}' for r in ('engineer', 'designer', 'marketer', 'support', 'security', 'sales')],
                   'role_engineer_tucked'])
# The budget covers the whole kit; a character draws one part per slot (one hair, one role garment),
# so variants such as hair_6_hp add to the file, not to any one person.
export(budget=24000, zfight_kit=True)
