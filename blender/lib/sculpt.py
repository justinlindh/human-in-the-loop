"""Sculpting with blended solids: shapes are distance fields on a grid, unioned with soft or tight
blends, meshed with OpenVDB, reduced to a triangle target, and shaded from the field's gradient, so
a low-poly mesh keeps smooth highlights and crisp creases. Blender axes: Z up, front faces -Y.

`--detail <share>` on the script's command line scales every part's triangle target."""
import math
import sys
import numpy as np
import openvdb
import bpy

DETAIL = float(sys.argv[sys.argv.index('--detail') + 1]) if '--detail' in sys.argv else 1.0


def V(*c):
    return np.array(c, dtype=np.float32)


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def length(v):
    return np.sqrt(np.sum(v * v, axis=-1))


def rot(rx=0, ry=0, rz=0):
    cx, sx, cy, sy, cz, sz = (f(math.radians(a)) for a in (rx, ry, rz) for f in (math.cos, math.sin))
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return (Z @ Y @ X).astype(np.float32)


def local(p, c, r=None):
    q = p - V(*c)
    return q if r is None else q @ r          # rows times R is the inverse rotation


def ellipsoid(c, s, r=None, n=2.0):
    s = V(*s)

    def f(p):
        q = np.abs(local(p, c, r))
        if n == 2.0:
            k0, k1 = length(q / s), length(q / (s * s))
            return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
        u = q / s
        g = np.sum(u ** n, axis=-1) ** (1 / n)
        grad = length((u ** (n - 1)) / s) * np.maximum(g, 1e-6) ** (1 - n)
        return (g - 1) / np.maximum(grad, 1e-3)
    m = float(max(s))
    f.box = (V(*c) - m, V(*c) + m)
    return f


def rbox(c, half, r, rt=None):
    h = V(*half) - r

    def f(p):
        q = np.abs(local(p, c, rt)) - h
        return length(np.maximum(q, 0)) + np.minimum(np.max(q, axis=-1), 0) - r
    m = float(np.linalg.norm(half))
    f.box = (V(*c) - m, V(*c) + m)
    return f


def torus(c, major, minor, r=None, sx=1.0, sy=1.0, flat=1.0):
    """A ring lying in its local XY plane; sx and sy stretch it to an ellipse, flat scales its height."""
    def f(p):
        q = local(p, c, r)
        a = np.sqrt((q[..., 0] / sx) ** 2 + (q[..., 1] / sy) ** 2) - major
        return np.sqrt(a * a + (q[..., 2] / flat) ** 2) - minor
    m = major * max(sx, sy) + minor * max(1, flat)
    f.box = (V(*c) - m, V(*c) + m)
    return f


def tube(pts, radii, k=0.0, thick=None, normals=None):
    """A swept tube through pts with a radius at each. With `thick` and `normals` it is a flat strand:
    `radii` is its half-width and `thick` its half-thickness along the normal."""
    pts = [V(*p) for p in pts]

    def f(p):
        d = None
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            ba = b - a
            pa = p - a
            h = np.clip((pa @ ba) / max(float(ba @ ba), 1e-9), 0, 1)
            q = pa - h[..., None] * ba
            w = radii[i] + (radii[i + 1] - radii[i]) * h
            if thick is None:
                e = length(q) - w
            else:
                nn = normals[i] + (normals[i + 1] - normals[i]) * 0.5
                nn = nn / max(float(np.linalg.norm(nn)), 1e-6)
                t = thick[i] + (thick[i + 1] - thick[i]) * h
                dn = q @ nn
                ds = np.sqrt(np.maximum(np.sum(q * q, axis=-1) - dn * dn, 0))
                e = np.sqrt((ds * t / np.maximum(w, 1e-4)) ** 2 + dn * dn) - t
            d = e if d is None else smin(d, e, k)
        return d
    m = max(radii) + 0.01
    f.box = (np.min(pts, axis=0) - m, np.max(pts, axis=0) + m)
    return f


def trilinear(grid, c):
    """grid read at fractional indices c (n by 3), blending its 8 neighbours; past an edge it reads the edge."""
    top = np.array(grid.shape) - 1
    c = np.clip(c, 0, top)
    i = np.minimum(c.astype(int), np.maximum(top - 1, 0))
    j = np.minimum(i + 1, top)
    t = c - i
    out = 0.0
    for corner in range(8):
        far = [bool(corner >> a & 1) for a in range(3)]
        at = tuple((j if far[a] else i)[:, a] for a in range(3))
        out = out + grid[at] * np.prod([t[:, a] if far[a] else 1 - t[:, a] for a in range(3)], axis=0)
    return out


class Field:
    def __init__(self, lo, hi, voxel=0.0045):
        self.lo, self.h = V(*lo), voxel
        n = np.ceil((V(*hi) - self.lo) / voxel).astype(int) + 1
        ax = [self.lo[i] + voxel * np.arange(n[i], dtype=np.float32) for i in range(3)]
        self.P = np.stack(np.meshgrid(*ax, indexing='ij'), axis=-1)
        self.D = np.full(self.P.shape[:3], 1.0, dtype=np.float32)

    def _slice(self, f, pad):
        if getattr(f, 'box', None) is None:
            return (slice(None),) * 3
        lo = np.floor((f.box[0] - pad - self.lo) / self.h).astype(int)
        hi = np.ceil((f.box[1] + pad - self.lo) / self.h).astype(int) + 1
        return tuple(slice(max(0, int(a)), max(0, int(b))) for a, b in zip(lo, hi))

    def add(self, f, k=0.0):
        s = self._slice(f, k + 0.02)
        self.D[s] = smin(self.D[s], f(self.P[s]).astype(np.float32), k)
        return self

    def cut(self, f, k=0.0):
        """Remove what f covers."""
        self.D = smax(self.D, -f(self.P).astype(np.float32), k)
        return self

    def keep(self, f, k=0.0):
        """Keep only what f covers."""
        self.D = smax(self.D, f(self.P).astype(np.float32), k)
        return self

    def sample(self, pts):
        return trilinear(self.D, (pts - self.lo) / self.h)

    def normals(self, pts, h=None):
        h = h or self.h * 1.2
        g = np.stack([self.sample(pts + e) - self.sample(pts - e) for e in np.eye(3, dtype=np.float32) * h], axis=-1)
        return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-6)

    def mesh(self, name, tris, material, soft=1.2):
        """Mesh the field, reduce it to about `tris` triangles, and shade it from the gradient."""
        tris = int(tris * DETAIL)
        d = self.D.copy()
        for ax in range(3):                       # close the surface where it meets the grid's edge
            i = [slice(None)] * 3
            for end in (0, -1):
                i[ax] = end
                d[tuple(i)] = np.maximum(d[tuple(i)], self.h)
        g = openvdb.FloatGrid(1.0)
        g.copyFromArray(d)
        pts, tri, quad = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
        pts = np.asarray(pts) * self.h + self.lo
        faces = [tuple(int(i) for i in reversed(q)) for q in quad] + [tuple(int(i) for i in reversed(t)) for t in tri]
        me = bpy.data.meshes.new(name)
        me.from_pydata(pts.tolist(), [], faces)
        me.update()
        o = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(o)
        for s in bpy.context.selected_objects:
            s.select_set(False)
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        n = sum(len(f) - 2 for f in faces)
        if n > tris:
            m = o.modifiers.new('dec', 'DECIMATE')
            m.ratio = tris / n
            bpy.ops.object.modifier_apply(modifier=m.name)
        me = o.data
        me.validate()
        co = np.array([v.co for v in me.vertices], dtype=np.float32)
        for _ in range(2):                         # settle the kept vertices back on the surface
            nn = self.normals(co)
            co = co - nn * np.clip(self.sample(co), -self.h, self.h)[:, None]
        me.vertices.foreach_set('co', co.astype(np.float32).ravel())
        me.update()
        # Outward check: a mesh wound inside out would light from the wrong side.
        me.shade_smooth()
        nn = self.normals(co, self.h * soft)
        fn = np.array([p.normal for p in me.polygons])
        fc = np.array([nn[list(p.vertices)].mean(axis=0) for p in me.polygons])
        if float(np.mean(np.sum(fn * fc, axis=1))) < 0:
            me.flip_normals()
        # In a crease the gradient can point into the surface; those corners take the face's normal.
        corner = np.zeros((len(me.loops), 3), dtype=np.float32)
        for p in me.polygons:
            for li in p.loop_indices:
                v = nn[me.loops[li].vertex_index]
                corner[li] = v if float(v @ np.array(p.normal)) > 0.3 else p.normal
        me.normals_split_custom_set(corner.tolist())
        me.materials.append(material)
        return o
