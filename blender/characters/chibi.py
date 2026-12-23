"""Chibi character part kit, sculpted as blended solids (blender/lib/sculpt.py). Every part is its own
object whose origin is its pivot, so the game assembles and animates them with plain transforms:

  head (neck pivot at origin, head centre at z = HC), eyes, eye_shine, mouth_smile, mouth_flat,
  mouth_frown, blush, hair_0..19 (17 is bald and has none), hair_6_hp, under_short, _curly, _bob, _long (hair below a hat), beard_moustache, _goatee, _short, _full, acc_glasses, acc_glasses_square, _cat, ear_studs, _hoops, _aids, acc_headphones, acc_beanie, acc_cap
  torso_0..2 (waist pivot), top_stripes_0..2, top_block_0..2 (a second colour over a torso), lanyard, badge
  role_engineer (hood), role_engineer_tucked, role_designer (scarf), role_marketer (blazer),
  role_support (headset), role_security (vest), role_sales (jacket and gold tie)
  arm, sleeve_stripes (shoulder pivot), hand (wrist pivot), leg (hip pivot), shoe (ankle pivot), mug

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
from body import *
import bpy
import numpy as np

reset()
A = args()
ONLY = set(A[A.index('--only') + 1].split(',')) if '--only' in A else None
want = lambda n: ONLY is None or n in ONLY
if '--detail' not in sys.argv:                # the triangle targets below are for close-up renders
    sculpt.DETAIL = 0.33 if out_path().endswith('_low.glb') else 0.5


def pmat(name, hexv):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    rgb = [((int(hexv[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5)]
    m.diffuse_color = (*rgb, 1)
    return m


HAIR, SHIRT = pmat('pal_hair', '#4a3222'), pmat('pal_shirt', '#4f8cff')
PANTS, ROLE = pmat('pal_pants', '#2e3440'), pmat('pal_role', '#4f8cff')
SKIN = mat('skin_1')

# ---------------------------------------------------------------- head
EAR = (0.218, 0.012, -0.03)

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


def pulled(h, to, n=13, w=0.05, k=0.004):
    """Hair combed back from the hairline to a tie at direction `to`; k blends the locks together."""
    for i in range(n):
        az = -150 + 300 * i / (n - 1)
        el = float(np.interp(abs(az), [0, 40, 75, 100, 150], [33, 28, 6, -10, -28]))
        h.lock((az, el), to, w, 0.016, (0.006, 0.02, 0.016), tip=0.45, root=0.8, k=k)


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
    pulled(h, (180, 72), n=9, w=0.062, k=0.018)
    h.lock((180, -32), (180, 66), 0.085, 0.016, (0.006, 0.02, 0.016), tip=0.5, root=0.9, k=0.022)   # up the nape
    h.blob((0, 0.075, 0.266), (0.084, 0.082, 0.068), 0.008)
    h.F.add(torus((0, 0.075, 0.226), 0.062, 0.022, rot(-6, 0, 0)), 0.012)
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

SCARF = pmat('pal_scarf', '#8a5fa8')          # a headscarf's cloth; the game gives each its own colour


def hair_13():                                # locs to the shoulder, parted off the face
    h = Hair(SHORT, 0.016)
    for ring, (el, n) in enumerate([(70, 7), (46, 12), (20, 15)]):
        for i in range(n):
            az = (i + 0.5 * (ring % 2)) * 360 / n - 180
            if abs(az) < (78 if ring == 2 else 34):
                continue
            side = 1 if az > 0 else -1
            out = side * max(abs(az), 74)                      # those over the brow are swept round to the side
            low = -0.2 - 0.03 * ((i * 5 + ring) % 3) - 0.03 * (abs(out) > 120)
            d = direction(out, 0)
            pts = [on_head(direction(az, el), 0.012), on_head(direction((az + out) / 2, el * 0.55 + 4), 0.03 - 0.004 * ring),
                   on_head(direction(out, -8), 0.022 + 0.01 * (2 - ring)), V(d[0] * (0.218 + 0.012 * (2 - ring)), d[1] * 0.205 + 0.01, low)]
            h.free(pts, [0.021, 0.023, 0.022, 0.017], 0.004)
    h.done('hair_13', 2300)


def hair_14():                                # rows braided close to the head, into a bunch at the nape
    h = Hair(SHORT, 0.004)
    for j in range(-3, 4):
        side = math.radians(j * 23)
        pts = []
        for i in range(12):
            u = i / 11
            over = math.radians(34 + 8 * (abs(j) == 0) + (206 - 34) * u)          # from the brow, over the crown, to the nape
            s = side * (1 - 0.72 * max(0, u - 0.45) / 0.55)
            d = V(math.sin(s), -math.cos(s) * math.cos(over), math.cos(s) * math.sin(over))
            pts.append(on_head(d, 0.007))
        h.F.add(tube(pts, [0.012, *([0.0165, 0.0145] * 5), 0.012]), 0.002)
    h.F.add(torus((0, 0.212, -0.075), 0.03, 0.013, rot(74, 0, 0)), 0.004)
    for i in range(5):
        x = (i - 2) * 0.026
        h.free([V(x * 0.4, 0.2, -0.075), V(x, 0.246, -0.13), V(x * 1.25, 0.232, -0.23), V(x * 1.2, 0.222, -0.29 + 0.012 * abs(i - 2))], [0.016, 0.02, 0.018, 0.01], 0.003)
    h.done('hair_14', 2500)


def hair_15():                                # a headscarf: close round the face, folded under the chin, over the shoulders
    F = Field((-0.34, -0.34, -0.36), (0.34, 0.34, 0.3), 0.005)
    F.add(lambda p: skull_d(p) - 0.03)
    F.add(ellipsoid((0, 0.045, 0.06), (0.222, 0.2, 0.2), n=2.2), 0.05)
    F.add(ellipsoid((0, 0.012, -0.215), (0.158, 0.122, 0.082), n=2.2), 0.05)                    # gathered at the neck, flat enough in front for a mug
    F.add(torus((0, 0.004, -0.236), 0.128, 0.032, rot(10, 0, 0), 1.12, 0.84, 0.9), 0.02)        # and one turn round it
    n = [V(-0.3, -1, 0.2)] * 3
    F.add(tube([(0.13, -0.075, -0.2), (0.0, -0.136, -0.25), (-0.1, -0.13, -0.31)], [0.05, 0.055, 0.04], 0.01, [0.016] * 3, n), 0.012)   # the loose end, away from the hand that holds a mug
    F.cut(lambda p: smax((np.sqrt((p[..., 0] / 0.18) ** 2 + ((p[..., 2] + 0.012) / 0.17) ** 2) - 1) * 0.15, p[..., 1] + 0.06, 0.0), 0.02)

    def folds(p):                              # shallow creases from the brow over the crown
        return np.abs(np.sin(np.arctan2(p[..., 0], p[..., 2] + 0.35) * 13)) * 0.02 + 0.236 - length(p - V(0, 0.02, 0.0))
    F.cut(lambda p: smax(-folds(p) + 0.005, -(p[..., 2] - 0.02), 0.01) + 0.03, 0.01)
    F.cut(lambda p: skull_d(p) + 0.012, 0.0)
    at_head(F.mesh('hair_15', 2000, SCARF, soft=1.0))


def hair_16():                                # high-top fade: a tall flat top, the sides taken down to nothing
    h = Hair(SHORT, 0.006)

    def top(p):
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        r = 0.176 + 0.02 * np.clip((z - 0.12) / 0.16, 0, 1)
        g = ((np.abs(x) / r) ** 3 + (np.abs(y - 0.005) / (r * 0.98)) ** 3) ** (1 / 3)
        tilt = 0.27 + 0.1 * x - 0.06 * (y + 0.1)
        return smax(smax((g - 1) * r, z - tilt, 0.03), 0.105 - 0.12 * np.clip(y, 0, 0.2) - z, 0.02) - 0.003 * np.cos(x * 130) * np.cos(y * 130)
    top.box = (V(-0.22, -0.22, 0.05), V(0.22, 0.23, 0.34))
    h.F.add(top, 0.012)
    h.done('hair_16', 1500)


def hair_18():                                # a jaw-length bob of loose curls, full at the sides
    h = Hair(FULL, 0.024)
    for i in range(150):
        z = 1 - (i + 0.5) / 150 * 1.78
        az, el = math.degrees(i * GOLDEN) % 360 - 180, math.degrees(math.asin(z))
        a = abs(az)
        lim = float(np.interp(a, [0, 32, 50, 66, 180], [35, 31, 12, -52, -52]))
        if el < lim:
            continue
        r = 0.042 + 0.013 * ((i * 37) % 10) / 10
        swell = 0.012 + 0.022 * math.exp(-((el + 14) / 30) ** 2) * min(1, a / 90)      # no wider than the other long styles
        h.blob(tuple(on_head(direction(az, el), swell)), (r, r, r * 1.05), 0.008)
    h.done('hair_18', 2400)


def hair_19():                                # long and wavy from a low side parting
    h = Hair([(0, FRONT + 0.02), (30, FRONT + 0.004), (52, 0.055), (66, -0.03), (80, -0.1), (100, -0.14), (180, -0.17)], 0.026)

    def fall(p):
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        wave = 0.016 * np.sin(z * 38) * np.clip((0.05 - z) / 0.12, 0, 1)
        ks = [-0.36, -0.22, -0.06, 0.1]
        rx = np.interp(z, ks, [0.2, 0.246, 0.256, 0.25]).astype(np.float32) + wave
        ry = np.interp(z, ks, [0.075, 0.12, 0.205, 0.226]).astype(np.float32) + wave
        cy = np.interp(z, ks, [0.105, 0.095, 0.03, 0.008]).astype(np.float32)
        a = np.arctan2(x, y - cy)
        flute = np.cos(a * 7 + 1.6 * np.sin(z * 30))
        d = (np.sqrt((x / rx) ** 2 + ((y - cy) / ry) ** 2) - 1) * np.minimum(rx, ry) - 0.011 * flute * np.clip((0.12 - z) / 0.3, 0, 1)
        return smax(smax(d, -0.335 + 0.026 * (1 - flute) + 0.03 * a * a - z, 0.024), smax(z - 0.12, -0.01 - y, 0.0), 0.03)
    fall.box = (V(-0.32, -0.05, -0.4), V(0.32, 0.3, 0.16))
    h.F.add(fall, 0.02)
    for a, b, w in [((34, 72), (-22, 31), 0.07), ((34, 72), (-56, 16), 0.07), ((30, 76), (-84, 2), 0.07), ((36, 70), (58, 20), 0.06), ((44, 70), (84, 2), 0.066)]:
        h.lock(a, b, w, 0.026, (0.018, 0.042, 0.022), tip=0.6, root=0.7, bend=0.06 if b[0] < 0 else -0.04, k=0.006)
    for sx in (-1, 1):
        e = direction(sx * 96, 0)
        pts = [on_head(direction(sx * 90, 22), 0.022), on_head(direction(sx * 97, -8), 0.034), V(sx * 0.236, 0.012, -0.15), V(sx * 0.262, 0.0, -0.22), V(sx * 0.222, -0.02, -0.3)]
        h.strand(pts, [e] * 5, 0.06, 0.03, 0.4, 0.75, 0.008)
    h.done('hair_19', 2500)


for style in (hair_13, hair_14, hair_15, hair_16, hair_18, hair_19):          # 17 is bald
    if want(style.__name__):
        style()


# What shows of a head of hair below a hat. It stays inside the hats' own shapes and stops where they
# hide it; the band of hair over the brow is a thin one, so eyes and brows still show.
UNDER_TOP = 0.13


def under(name, line, thick, build, tris):
    h = Hair(line, thick)
    build(h)
    h.F.keep(lambda p: p[..., 2] - UNDER_TOP, 0.006)
    h.done(name, tris)


def under_short(h):
    for i in range(9):
        az = 100 + i * 20
        h.lock((az, 24), (az, -30 if abs(az - 180) > 30 else -34), 0.05, 0.013, (0.008, 0.016, 0.006), tip=0.35, root=0.9)


def under_curly(h):
    for i in range(96):
        z = 1 - (i + 0.5) / 96 * 2
        az, el = math.degrees(i * GOLDEN) % 360 - 180, math.degrees(math.asin(z))
        if -46 + 14 * (abs(az) < 100) < el < 14 and abs(az) > 62:
            r = 0.038 + 0.008 * ((i * 37) % 10) / 10
            h.blob(tuple(on_head(direction(az, el), 0.02 + 0.014 * (el < 4))), (r, r, r), 0.007)


def under_fall(hem, front):
    """A fall of hair from under the hat to `hem`, with a lock in front of each shoulder down to `front`."""
    def build(h):
        def fall(p):
            x, y, z = p[..., 0], p[..., 1], p[..., 2]
            ks = [-0.34, -0.2, -0.06, 0.06]
            rx = np.interp(z, ks, [0.16, 0.205, 0.236, 0.222]).astype(np.float32)
            ry = np.interp(z, ks, [0.06, 0.1, 0.19, 0.2]).astype(np.float32)
            cy = np.interp(z, ks, [0.11, 0.1, 0.03, 0.01]).astype(np.float32)
            a = np.arctan2(x, y - cy)
            flute = np.cos(a * 9)
            d = (np.sqrt((x / rx) ** 2 + ((y - cy) / ry) ** 2) - 1) * np.minimum(rx, ry) - 0.008 * flute * np.clip((0.02 - z) / 0.2, 0, 1)
            return smax(smax(d, hem + 0.02 * (1 - flute) + 0.03 * a * a - z, 0.02), smax(z - 0.1, -0.01 - y, 0.0), 0.03)
        fall.box = (V(-0.29, -0.05, -0.36), V(0.29, 0.27, 0.13))
        h.F.add(fall, 0.02)
        for sx in (-1, 1):
            e = direction(sx * 92, 0)
            h.strand([on_head(direction(sx * 84, 18), 0.012), on_head(direction(sx * 90, -10), 0.024), V(sx * 0.226, 0.0, (front - 0.05) * 0.62), V(sx * 0.21, -0.01, front)],
                     [e, e, e, e], 0.05, 0.026, 0.4, 0.75, 0.008)
    return build


if want('under_short'):
    under('under_short', SHORT, 0.014, under_short, 900)
if want('under_curly'):
    under('under_curly', SHORT, 0.014, under_curly, 1300)
if want('under_bob'):
    under('under_bob', FULL, 0.016, under_fall(-0.2, -0.19), 1000)
if want('under_long'):
    under('under_long', FULL, 0.016, under_fall(-0.325, -0.28), 1300)

# ---------------------------------------------------------------- facial hair
# The mouth is drawn by the game (face.js), and at its widest it reaches this far from its centre.
MOUTH = (0.0, -0.086, 0.06, 0.034)            # x, z, half-width, half-height


def moustache(F, w=1.0, k=0.004):
    for sx in (-1, 1):
        pts = [at_face(sx * x, z, 0.006) for x, z in ((0.002, -0.046), (0.03, -0.047), (0.06, -0.058), (0.078 * w, -0.08))]
        F.add(tube([tuple(p) for p in pts], [0.009, 0.0125, 0.0105, 0.004], 0.004), k)


def beard(name, tris, cheek, thick, long=0.0, narrow=None):
    """Hair over the jaw: `cheek` is its upper edge by degrees round from the front, `thick` its depth
    at the cheek and the chin, `long` how far it hangs below the chin."""
    F = Field((-0.26, -0.27, -0.29), (0.26, 0.08, 0.03), 0.0042)
    az, top = zip(*cheek)

    def jaw(p):
        a = np.degrees(np.abs(np.arctan2(p[..., 0], -p[..., 1])))
        down = np.clip((-0.07 - p[..., 2]) / 0.1, 0, 1)
        locks = 0.003 * np.cos(np.radians(a) * 17) * down
        d = smax(skull_d(p) - (thick[0] + (thick[1] - thick[0]) * down + locks), p[..., 2] - np.interp(a, az, top).astype(np.float32), 0.014)
        d = smax(d, (a - az[-1]) * 0.0035, 0.01)
        return d if narrow is None else smax(d, np.abs(p[..., 0]) - narrow, 0.014)
    F.add(jaw)
    if long:
        F.add(ellipsoid((0, -0.135, -0.165 - long * 0.4), (0.088, 0.062, 0.05 + long * 0.6), rot(-10, 0, 0)), 0.03)
    x, z, w, h = MOUTH
    F.cut(lambda p: (np.sqrt(((p[..., 0] - x) / w) ** 2 + ((p[..., 2] - z) / h) ** 2) - 1) * h, 0.008)
    if narrow is None:
        moustache(F)
    F.cut(lambda p: skull_d(p) + 0.01, 0.0)
    at_head(F.mesh(name, tris, HAIR, soft=1.0))


if want('beard_moustache'):
    F = Field((-0.12, -0.26, -0.13), (0.12, -0.08, 0.0), 0.003)
    moustache(F, 1.08)
    F.cut(lambda p: skull_d(p) + 0.008, 0.0)
    at_head(F.mesh('beard_moustache', 260, HAIR))
if want('beard_goatee'):
    beard('beard_goatee', 260, [(0, -0.1), (180, -0.1)], (0.012, 0.024), narrow=0.048)
if want('beard_short'):
    beard('beard_short', 620, [(0, -0.05), (20, -0.052), (34, -0.066), (58, -0.06), (76, -0.03), (90, 0.01)], (0.008, 0.016))
if want('beard_full'):
    beard('beard_full', 800, [(0, -0.046), (20, -0.048), (34, -0.056), (58, -0.045), (76, -0.015), (92, 0.02)], (0.014, 0.034), long=0.05)

# ---------------------------------------------------------------- body
BODY =((-0.25, -0.22, -0.06), (0.25, 0.24, T + 0.12))
for i in range(3):
    if want(f'torso_{i}'):
        F = Field(*BODY, 0.0045)
        F.add(torso_shape(i))
        F.add(hem_band(i, 0.004, -0.01, 0.022), 0.003)
        F.add(neckband(), 0.004)
        top = F.mesh(f'torso_{i}_top', 760, SHIRT)
        H = Field((-0.22, -0.18, -0.1), (0.22, 0.18, 0.08), 0.0045)
        # The thighs' round tops do the rest, so someone seated rests on them and not in the cushion.
        H.add(ellipsoid((0, 0, 0.02), (WAIST[i][0] - 0.006, WAIST[i][1] - 0.016, 0.034), n=2.5))
        hips = H.mesh(f'torso_{i}_hips', 260, PANTS)
        join([top, hips], f'torso_{i}')

# A second colour over a plain top: two stripes round the chest, or the whole lower half; and the
# stripes' match on the sleeve.
for i in range(3):
    if want(f'top_stripes_{i}'):
        F = Field(*BODY, 0.0045)
        F.add(cloth_bands(i, 0.0045, [(0.052, 0.09), (0.128, 0.166)]))
        F.mesh(f'top_stripes_{i}', 420, mat('paper'))
    if want(f'top_block_{i}'):
        F = Field(*BODY, 0.0045)
        F.add(cloth_bands(i, 0.006, [(0, 0.15)]))
        hem = hem_band(i, 0.0085, -0.03, 0.03)
        F.add(lambda p: hem(p + V(0, 0, 0.003)), 0.003)       # wraps the torso's own hem, so none of it shows
        F.mesh(f'top_block_{i}', 480, mat('paper'))
if want('sleeve_stripes'):
    F = Field((-0.09, -0.09, -ARM_L - 0.05), (0.09, 0.09, 0.08), 0.0035)
    F.add(lambda p: smax(arm_shape(0.004)(p), np.minimum(np.abs(p[..., 2] + 0.062), np.abs(p[..., 2] + 0.122)) - 0.0165, 0.002))
    F.mesh('sleeve_stripes', 200, mat('paper'))

if want('arm'):
    F = Field((-0.09, -0.09, -ARM_L - 0.05), (0.09, 0.09, 0.08), 0.0035)
    F.add(arm_shape())
    F.add(torus((0, -0.002, -ARM_L + 0.014), 0.033, 0.0115, flat=1.25), 0.005)
    F.mesh('arm', 300, SHIRT)
if want('hand'):
    F = Field((-0.07, -0.09, -0.1), (0.07, 0.07, 0.05), 0.003)
    F.add(ellipsoid((0, 0, -0.036), (0.036, 0.046, 0.05), n=2.3))
    F.add(tube([(0, -0.024, -0.014), (0, -0.05, -0.034), (0, -0.056, -0.052)], [0.017, 0.0165, 0.014]), 0.01)       # thumb
    F.add(tube([(0, 0, 0.012), (0, 0, -0.02)], [0.026, 0.028]), 0.012)                                               # wrist
    F.mesh('hand', 300, SKIN)
if want('leg'):
    leg_field().mesh('leg', 300, PANTS)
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
    thick, slim = shell(0.02), torso_shape(B, 0.013)
    F.add(lambda p: smax(thick(p), np.where(p[..., 1] < 0, slim(p), -1).astype(np.float32), 0.0))   # slimmer in front, to clear a desk edge

    def opening(p):                          # a deep V in front, closed at one button, cut away at the hem
        x, z = np.abs(p[..., 0]), p[..., 2]
        w = np.interp(z / T, [-0.1, 0.0, 0.3, 0.4, 1.05], [0.05, 0.034, 0.004, 0.004, 0.078]).astype(np.float32)
        return smax(x - w, p[..., 1] + 0.02, 0.0)
    F.cut(opening, 0.004)
    for sx in (-1, 1):                         # lapels, notched collar
        n = [V(sx * 0.25, -1, 0.1)] * 3
        F.add(tube([(sx * 0.02, -front(0.014), T * 0.42), (sx * 0.05, -front(0.015), T * 0.66), (sx * 0.072, -front(-0.008), T * 0.9)], [0.008, 0.026, 0.02], 0.004, [0.007] * 3, n), 0.002)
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

if want('acc_glasses'):
    glasses('acc_glasses', mat('plastic_charcoal'))
if want('acc_glasses_square'):
    glasses('acc_glasses_square', mat('plastic_charcoal'), rim=0.0075, brow=0.002, shape=rim_square)
if want('acc_glasses_cat'):
    glasses('acc_glasses_cat', mat('plastic_charcoal'), rim=0.0052, brow=0.0035, shape=rim_cat)
# Earrings and hearing aids, for styles that leave the ear showing. Bigger than life, so they read from afar.
if want('ear_studs'):
    F = Field((-0.27, -0.05, -0.11), (0.27, 0.06, -0.04), 0.0028)
    for sx in (-1, 1):
        F.add(ellipsoid((sx * 0.23, 0.0, -0.074), (0.0135, 0.0135, 0.0135)))
    at_head(F.mesh('ear_studs', 120, mat('gold')))
if want('ear_hoops'):
    F = Field((-0.28, -0.07, -0.16), (0.28, 0.08, -0.04), 0.0028)
    for sx in (-1, 1):
        F.add(torus((sx * 0.232, 0.0, -0.1), 0.029, 0.0062, rot(90, 0, sx * 40)))
    at_head(F.mesh('ear_hoops', 260, mat('gold')))
if want('ear_aids'):                          # a case behind the ear, with a tube forward into it
    F = Field((-0.28, -0.06, -0.09), (0.28, 0.1, 0.06), 0.0028)
    for sx in (-1, 1):
        F.add(tube([(sx * 0.24, 0.062, -0.045), (sx * 0.246, 0.054, -0.008), (sx * 0.246, 0.026, 0.02)], [0.0125, 0.0145, 0.01]))
        F.add(tube([(sx * 0.246, 0.026, 0.02), (sx * 0.247, -0.008, 0.012), (sx * 0.236, -0.016, -0.026)], [0.008, 0.0062, 0.009]), 0.003)
    at_head(F.mesh('ear_aids', 260, mat('fabric_teal')))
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
    at_head(join([a, b], 'acc_beanie'))
    at_head(P.mesh('acc_beanie_pom', 320, mat('paper')))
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
if want('acc_ballcap'):                       # a baseball cap: a tall front, a curved bill, a contrasting button and bill
    line = FRONT + 0.03
    F = Field((-0.3, -0.3, -0.16), (0.3, 0.3, 0.34), 0.0045)

    def crown(p):
        a = np.degrees(np.arctan2(p[..., 0], -p[..., 1]))
        seam = 0.0035 * np.exp(-((((a + 30) % 60) - 30) / 3.0) ** 2)
        s = smin(ellipsoid((0, 0.012, 0.03), (0.238, 0.228, 0.238), n=2.15)(p), ellipsoid((0, -0.085, 0.13), (0.165, 0.142, 0.13), n=2.4)(p), 0.03)
        tilt = p[..., 2] - line + np.clip(np.abs(p[..., 0]) - 0.05, 0, 0.2) * 0.32 + np.clip(p[..., 1], 0, 0.3) * 0.2
        return smax(s + seam, -tilt, 0.008)
    F.add(crown)
    a = F.mesh('bc', 900, mat('fabric_teal'))
    G = Field((-0.24, -0.46, 0.0), (0.24, 0.05, 0.32), 0.004)

    def bill(p):
        x, y = p[..., 0] / 0.142, (p[..., 1] + 0.17) / 0.17
        g = (np.abs(x) ** 2.6 + np.abs(y) ** 2.6) ** (1 / 2.6)
        z = line + 0.012 - (p[..., 1] + 0.2) * 0.2 - (p[..., 0] ** 2) * 2.0
        return smax((g - 1) * 0.14, np.abs(p[..., 2] - z) - 0.0075, 0.008)
    G.add(bill)
    G.cut(ellipsoid((0, 0.012, 0.03), (0.232, 0.222, 0.232), n=2.15), 0.002)
    G.add(ellipsoid((0, 0.012, 0.268), (0.022, 0.022, 0.013)), 0.0)
    b = G.mesh('bc_bill', 420, mat('fabric_mustard'))
    at_head(join([a, b], 'acc_ballcap'))
if want('acc_bucket'):                        # a bucket hat, its brim lifted at the front so the eyes show
    line = FRONT + 0.034
    F = Field((-0.36, -0.36, -0.06), (0.36, 0.36, 0.32), 0.0048)

    def bucket(p):
        x, y, z = p[..., 0], p[..., 1] - 0.012, p[..., 2]
        lift = line - np.clip(y + 0.1, 0, 0.35) * 0.16
        r = np.sqrt(x * x + (y / 0.96) ** 2)
        side = r - np.interp(z, [0.05, 0.27], [0.246, 0.196]).astype(np.float32)
        crown = smax(smax(side, z - 0.268 + r * r * 0.35, 0.022), lift - z, 0.006)
        slope = lift + 0.014 - (r - 0.23) * np.interp(np.arctan2(np.abs(x), -y), [0.7, 1.5], [0.0, 0.9]).astype(np.float32)
        return smin(crown, smax(np.abs(z - slope) - 0.0105, smax(r - 0.288, 0.2 - r, 0.004), 0.008), 0.014)
    F.add(bucket)
    a = F.mesh('bk', 1300, mat('fabric_teal'))
    G = Field((-0.3, -0.3, -0.02), (0.3, 0.3, 0.26), 0.0045)

    def band(p):
        x, y, z = p[..., 0], p[..., 1] - 0.012, p[..., 2]
        lift = line - np.clip(y + 0.1, 0, 0.35) * 0.16
        r = np.sqrt(x * x + (y / 0.96) ** 2) - np.interp(z, [0.05, 0.27], [0.246, 0.196]).astype(np.float32)
        return smax(np.abs(r) - 0.008, np.abs(z - lift - 0.052) - 0.013, 0.003)
    G.add(band)
    b = G.mesh('bk_band', 300, mat('fabric_mustard'))
    at_head(join([a, b], 'acc_bucket'))

# ---------------------------------------------------------------- parts the game only reads positions from
if want('eyes'):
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
                   *[f'hair_{i}' for i in (*range(17), 18, 19)], 'hair_6_hp', 'acc_glasses', 'acc_glasses_square', 'acc_glasses_cat', 'ear_studs', 'ear_hoops', 'ear_aids', 'acc_headphones', 'acc_beanie', 'acc_beanie_pom', 'acc_cap', 'acc_ballcap', 'acc_bucket',
                   'under_short', 'under_curly', 'under_bob', 'under_long', *[f'beard_{b}' for b in ('moustache', 'goatee', 'short', 'full')], 'torso_0', 'torso_1', 'torso_2', *[f'top_{t}_{i}' for t in ('stripes', 'block') for i in range(3)], 'sleeve_stripes', 'lanyard', 'badge', 'arm', 'hand', 'leg', 'shoe', 'mug',
                   *[f'role_{r}' for r in ('engineer', 'designer', 'marketer', 'support', 'security', 'sales')],
                   'role_engineer_tucked'])
# The budget covers the whole kit; a character draws one part per slot (one hair, one role garment),
# so variants such as hair_6_hp add to the file, not to any one person.
export(budget=38000, zfight_kit=True)
