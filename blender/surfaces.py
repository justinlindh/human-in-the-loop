"""Tiling textures for the office's floors, walls and desk mats: python3 blender/surfaces.py [name ...]

Needs numpy and Pillow, not Blender. Every texture wraps. Colours come from src/render/palette.js. The
ones marked "shade" are grey maps the game multiplies onto a palette colour (an era's carpet, a wall,
a team's mat). Drawn at twice the size and halved, so edges are smooth. src/render/surfaces.js says how
many metres each one covers.
"""
import os
import re
import sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../public/models/surfaces')
PALETTE = dict(re.findall(r"^\s+(\w+): '(#[0-9a-f]{6})'", open(os.path.join(HERE, '../src/render/palette.js')).read(), re.M))
N = 1024


def rgb(key):
    h = PALETTE[key]
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def noise(seed, along, across):
    """Wrapping noise, mean 0 and spread 1, whose features are about along x across of the tile."""
    fy, fx = np.fft.fftfreq(N)[:, None] * N, np.fft.fftfreq(N)[None, :] * N
    keep = np.exp(-0.5 * ((fx * along) ** 2 + (fy * across) ** 2))
    a = np.fft.ifft2(np.fft.fft2(np.random.default_rng(seed).standard_normal((N, N))) * keep).real
    return ((a - a.mean()) / a.std()).astype(np.float32)


def clouds(seed):
    return 0.7 * noise(seed, 0.07, 0.07) + 0.3 * noise(seed + 1, 0.02, 0.02)


def grain(seed):
    return 0.6 * noise(seed, 0.09, 0.0035) + 0.4 * noise(seed + 1, 0.05, 0.0014)


def grid():
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N
    return x, y


def edge(d, w):
    """1 at an edge, falling to 0 at distance w from it."""
    return np.clip(1 - d / w, 0, 1)


def save(name, c, quality=84):
    if c.ndim == 2:
        c = np.repeat(c[..., None], 3, 2)
    im = Image.fromarray((np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((512, 512), Image.BOX)
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, name + '.webp')
    im.save(p, quality=quality, method=6)
    print(name, round(os.path.getsize(p) / 1024, 1), 'KB')


def planks(tones, gap, rows, joints, streak, groove, seed):
    x, y = grid()
    row = np.floor(y * rows).astype(int)
    fy = (y * rows) % 1 / rows
    off = np.array([(i * 0.381966) % 1 for i in range(rows)])[row]
    lx = (x + off) % 1 * joints
    fx = (lx % 1) / joints
    pid = row * joints + np.floor(lx).astype(int)
    order = np.random.default_rng(seed).permutation(rows * joints)
    tone = np.array([rgb(t) for t in tones])[order[pid] % len(tones)]
    yy, xx = np.mgrid[0:N, 0:N]
    shift = (order * 137) % N
    g = grain(seed)[(yy + shift[pid]) % N, (xx + shift[pid] * 3) % N]
    c = tone * (1 + streak * g[..., None])
    dy, dx = np.minimum(fy, 1 / rows - fy), np.minimum(fx, 1 / joints - fx)
    c = c * (1 + 0.06 * edge(fy, groove * 2.4))[..., None]
    dark = np.maximum(edge(dy, groove * 0.55), edge(dx, groove * 0.45))[..., None]
    return c * (1 - dark) + rgb(gap) * dark


def wood():
    save('wood', planks(['plank_a', 'plank_b', 'plank_c', 'plank_d'], 'plank_gap', 10, 2, 0.03, 0.011, 3))


def deck():
    save('deck', planks(['deck_a', 'deck_b', 'deck_c'], 'deck_gap', 8, 1, 0.045, 0.016, 5))


def concrete():
    x, y = grid()
    # One saw-cut joint each way, with a lit lip.
    d = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y))
    v = (1 + 0.008 * clouds(11) + 0.006 * noise(13, 0.004, 0.004)) * (1 + 0.045 * edge(np.abs(d - 0.010), 0.006)) * (1 - 0.5 * edge(d, 0.0055))
    save('concrete', rgb('slab') * v[..., None])


def tile():
    """Stone tiles, two shades on a checker, with a few soft chips."""
    x, y = grid()
    checker = ((np.floor(x * 2) + np.floor(y * 2)) % 2)[..., None]
    c = (rgb('stone') * (1 - checker) + rgb('stone_alt') * checker) * (1 + 0.012 * clouds(17))[..., None]
    rng = np.random.default_rng(19)
    chips = [rgb(k) for k in ('paper', 'slab', 'laminate', 'plank_c')]
    for i, (cx, cy) in enumerate(rng.random((130, 2))):
        r = 0.009 + 0.016 * rng.random() ** 2
        dx, dy = (x - cx + 0.5) % 1 - 0.5, (y - cy + 0.5) % 1 - 0.5
        n, t0 = 5 + i % 3, rng.random() * 6.28
        d = np.max([dx * np.cos(t0 + k * 6.283 / n) + dy * np.sin(t0 + k * 6.283 / n) for k in range(n)], axis=0)
        k = np.clip((r - d) * N / 2, 0, 1)[..., None] * 0.2
        c = c * (1 - k) + chips[i % len(chips)] * k
    half = lambda v: np.minimum(v % 0.5, 0.5 - v % 0.5)
    j = edge(np.minimum(half(x), half(y)), 0.007)[..., None] * 0.7
    save('tile', c * (1 - j) + rgb('stone_joint') * j)


def carpet():
    """Shade: pile tiles, each a quarter turn from the next."""
    x, y = grid()
    turn = (np.floor(x * 4) + np.floor(y * 4)) % 2
    g = noise(23, 0.006, 0.0014)
    v = 0.955 + np.where(turn > 0, 0.022, -0.022) + 0.015 * np.where(turn > 0, g, g.T) + 0.006 * clouds(29)
    v += (np.random.default_rng(31).random(16) - 0.5)[(np.floor(y * 4) * 4 + np.floor(x * 4)).astype(int)] * 0.028
    q = lambda t: np.minimum(t % 0.25, 0.25 - t % 0.25)
    save('carpet', v * (1 - 0.085 * edge(np.minimum(q(x), q(y)), 0.0055)))


def bond(rows, cols, mortar, bevel, joint, vary, seed):
    """Shade: blocks or bricks in running bond, lit from the top left."""
    x, y = grid()
    row = np.floor(y * rows).astype(int)
    lx = (x * cols + 0.5 * (row % 2)) % cols
    fy, fx = (y * rows) % 1 / rows, (lx % 1) / cols
    dl, dr, dt, db = fx, 1 / cols - fx, fy, 1 / rows - fy
    v = 0.955 * (1 + (np.random.default_rng(seed).random(rows * cols) - 0.5)[row * cols + np.floor(lx).astype(int)] * vary)
    v *= 1 + 0.010 * clouds(seed) + 0.006 * noise(seed + 5, 0.004, 0.004)
    v *= 1 + 0.045 * edge(np.minimum(dt, dl) - mortar, bevel) - 0.08 * edge(np.minimum(db, dr) - mortar, bevel)
    k = np.clip((mortar - np.minimum(np.minimum(dl, dr), np.minimum(dt, db))) * N / 2 + 0.5, 0, 1)
    return v * (1 - k) + joint * k


def block():
    save('block', bond(8, 4, 0.0042, 0.010, 0.80, 0.06, 37))


def brick():
    save('brick', bond(16, 5, 0.0032, 0.007, 0.84, 0.055, 41))


def plaster():
    save('plaster', 0.965 * (1 + 0.010 * clouds(43) + 0.004 * noise(47, 0.006, 0.006)))


def panel():
    """Shade: upright boards with a groove between, for the lower half of the walls."""
    x, _ = grid()
    f = (x * 8) % 1 / 8
    v = 0.96 + 0.04 * edge(f, 0.016) - 0.28 * edge(np.minimum(f, 1 / 8 - f), 0.0065) + 0.010 * grain(53).T
    save('panel', np.broadcast_to(v, (N, N)))


def mat():
    """Shade: a desk mat with a bound edge, an inner stripe and a soft weave. Covers the mat once."""
    x, y = grid()
    w, h = 0.92, 1.9
    d = np.minimum(np.minimum(x, 1 - x) * w, np.minimum(y, 1 - y) * h)
    v = 0.965 + 0.010 * clouds(59) + 0.012 * np.sign(np.sin(y * h * np.pi / 0.05))
    v = np.where(d < 0.05, 0.82, v)
    save('mat', np.where((d > 0.085) & (d < 0.105), 0.88, v))


ALL = [wood, deck, concrete, tile, carpet, block, brick, plaster, panel, mat]
if __name__ == '__main__':
    want = set(sys.argv[1:])
    unknown = want - {f.__name__ for f in ALL}
    if unknown:
        sys.exit(f"surfaces.py: no texture called {', '.join(sorted(unknown))}; there are {', '.join(f.__name__ for f in ALL)}")
    for fn in ALL:
        if not want or fn.__name__ in want:
            fn()
