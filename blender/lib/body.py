"""The people's shared body, as distance fields: the skull, the torso in three builds, and the limbs.

The character kit meshes these; clothes are cut from the same shapes, so they fit the body under them.
Head shapes sit around the head centre, HC above the neck pivot. Torso shapes hang from the waist
pivot, arms from the shoulder and legs from the hip. -Y is the front.
"""
import math
import numpy as np
from sculpt import *

HC = 0.22                                     # head centre above the neck pivot
TORSO_H = T = 0.30
LEG_L = 0.25
ARM_L = 0.2

SKULL = [ellipsoid((0, 0.0, 0.012), (0.218, 0.2, 0.196), n=2.35),
         ellipsoid((0, -0.018, -0.07), (0.196, 0.178, 0.128), n=2.2)]
CHEEK = 0.07                                  # how softly the jaw joins the skull
EX, EZ = 0.088, 0.0                           # eye centres as glasses frame them

WAIST = [(0.112, 0.082), (0.13, 0.092), (0.158, 0.112)]
CHEST = [(0.124, 0.09), (0.144, 0.1), (0.174, 0.12)]
SHOULDER = [0.148, 0.166, 0.194]              # shoulder pivots, out from the spine; character.js has the same
B = 1                                         # garments are modelled on the middle build; the game scales them


def at_head(o):
    """Head parts are sculpted around the head centre and hung from the neck pivot."""
    o.location.z += HC
    return o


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


def at_face(x, z, lift):
    """The point `lift` in front of the face at (x, z)."""
    d = V(x, -0.2, z)
    return on_head(d / np.linalg.norm(d), lift)


def hem_z(p, i):
    """Height of the hem: it curves up at the front and back, so it clears the seat when someone leans over."""
    return 0.036 * (p[..., 1] / WAIST[i][1]) ** 2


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
        d = smax(side, np.maximum(hem_z(p, i) - p[..., 2] - 0.004, p[..., 2] - T - 0.004 - grow), 0.012)
        q = np.stack([(x - SHOULDER[i] + 0.014) / 0.05, p[..., 1] / 0.05, (p[..., 2] - T + 0.062) / 0.052], axis=-1)
        d = smin(d, (np.sqrt(np.sum(q * q, axis=-1)) - 1) * 0.05 - grow, 0.045)
        return smax(d, x - SHOULDER[i] - 0.004, 0.012)      # the arm covers it from here out
    m = V(max(c[0], SHOULDER[i] + 0.036) + grow + 0.05, c[1] + grow + 0.05, 0)
    f.box = (V(0, 0, -0.03) - m, V(0, 0, T + 0.04) + m)
    return f


def shell(out, inn=0.002, build=B):
    """A layer of cloth between `inn` and `out` above the torso."""
    a, b = torso_shape(build, out), torso_shape(build, inn)

    def f(p):
        return smax(a(p), -b(p), 0.003)
    f.box = a.box
    return f


def hem_band(build, out, inn, height):
    """A band of cloth along the hem, `height` tall."""
    s = shell(out, inn, build)

    def f(p):
        return smax(s(p), p[..., 2] - hem_z(p, build) - height, 0.004)
    f.box = s.box
    return f


def cloth_bands(build, out, spans):
    """Cloth laid over the torso between each (low, high) height, following the hem's curve at the bottom."""
    s = shell(out, -0.004, build)

    def f(p):
        z = p[..., 2]
        d = None
        for lo, hi in spans:
            b = np.maximum(lo - z, z - hi) if lo > 0 else z - hi
            d = b if d is None else np.minimum(d, b)
        return smax(s(p), d, 0.002)
    f.box = s.box
    return f


def front(depth=0.0):
    return CHEST[B][1] + depth


def chest_at(x, z, lift=0.0):
    """The point on the middle build's front at (x, z), `lift` in front of the cloth."""
    f = torso_shape(B, lift)
    lo, hi = 0.0, 0.25
    for _ in range(24):
        mid = (lo + hi) / 2
        if float(f(V(x, -mid, z)[None])[0]) < 0:
            lo = mid
        else:
            hi = mid
    return V(x, -lo, z)


def neckband(radius=0.013):
    return torus((0, -0.004, T - 0.004), 0.066, radius, rot(10, 0, 0), 1.0, 0.95)


ARM_R = [0.045, 0.042, 0.037]


def arm_shape(grow=0.0):
    return tube([(0, 0, -0.004), (0, 0.005, -ARM_L * 0.45), (0, -0.002, -ARM_L + 0.02)], [r + grow for r in ARM_R])


def leg_field(radii=(0.066, 0.06, 0.054), turn_up=True):
    F = Field((-0.1, -0.1, -LEG_L - 0.04), (0.1, 0.1, 0.08), 0.0038)
    F.add(tube([(0, 0, 0.0), (0, -0.003, -LEG_L * 0.5), (0, 0, -LEG_L + 0.012)], list(radii)))
    if turn_up:
        F.add(torus((0, 0, -LEG_L + 0.014), radii[2] - 0.004, 0.0115, flat=1.7), 0.004)
    F.keep(lambda p: -p[..., 2] - LEG_L - 0.004, 0.006)
    return F


def rim_square(u, w):
    """A square rim's outline: below 0 inside it. `u` runs outward from the nose, `w` up."""
    return ((np.abs(u / 0.064) ** 5 + np.abs(w / 0.052) ** 5) ** 0.2 - 1) * 0.054


def rim_cat(u, w):
    """An outline that sweeps up to a point at its outer corner."""
    lift = np.clip(u, 0, None)
    w = w - 7.5 * lift ** 2 - 0.004
    return (np.sqrt((u / 0.068) ** 2 + (w / 0.056) ** 2) - 1) * 0.056


def glasses(name, material, rim=0.0068, brow=0.0, shape=None):
    """Frames round both eyes with temples back to the ears; `brow` thickens the top of each rim. They are
    round unless `shape` gives another outline."""
    F = Field((-0.27, -0.27, -0.09), (0.27, 0.06, 0.09), 0.0032)
    r = 0.062
    for sx in (-1, 1):
        c = on_head(direction(sx * math.degrees(math.atan2(EX, 0.2)), math.degrees(math.atan2(EZ, 0.2))), 0.016)

        def frame(p, c=c, sx=sx):
            t = math.radians(20)
            x, y, z = (p[..., k] - float(c[k]) for k in range(3))
            u, depth = sx * x * math.cos(t) + y * math.sin(t), y * math.cos(t) - sx * x * math.sin(t)
            return np.sqrt(shape(u, z) ** 2 + depth ** 2) - rim - brow * np.clip(z / 0.05, 0, 1)
        F.add(frame if shape else torus(tuple(c), r, rim, rot(90, 0, sx * 20), 1.0, 0.92))
        F.add(tube([tuple(c + V(sx * r * 0.95, 0.02, 0.012)), (sx * 0.232, -0.06, 0.01), (sx * 0.236, 0.005, 0.0)], [0.0055] * 3))
        if brow and not shape:
            t = math.radians(20)
            arc = []
            for a in (-62, -31, 0, 31, 62):
                u, w = math.sin(math.radians(a)) * r, math.cos(math.radians(a)) * r * 0.92
                arc.append(tuple(c + V(u * math.cos(t), sx * u * math.sin(t) - 0.001, w + 0.002)))
            F.add(tube(arc, [rim + brow * k for k in (0.4, 0.9, 1, 0.9, 0.4)]), 0.002)
    f0 = on_head(direction(0, 4), 0.018)
    F.add(tube([(-EX + r, float(f0[1]) + 0.004, EZ + 0.012), (0, float(f0[1]), EZ + 0.02), (EX - r, float(f0[1]) + 0.004, EZ + 0.012)], [0.0055] * 3))
    return at_head(F.mesh(name, 620, material))
