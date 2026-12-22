"""Reusable furniture builders shared by props and tiered shop items.

Every builder takes a name prefix p (keeps object names unique inside one file) plus a
placement x, y, rz, and returns the list of static parts to join. Parts that the game animates
(screens, LEDs) are created as separate named objects and are not returned.
"""
import math
from common import box, cyl, uvsphere, torus, plane, lathe, place


def desk(p, x=0, y=0, rz=0, W=1.3, D=0.7, H=0.62, top='wood_honey', frame='metal_dark', tray=True):
    T = 0.06
    parts = [box(f'{p}top', (W, D, T), (0, 0, H - T / 2), top, bevel=0.022, segments=3)]
    for sx in (-1, 1):
        lx = sx * (W / 2 - 0.1)
        for sy in (-1, 1):
            parts.append(box(f'{p}leg{sx}{sy}', (0.05, 0.05, H - T), (lx, sy * (D / 2 - 0.09), (H - T) / 2), frame, bevel=0.012))
        parts.append(box(f'{p}foot{sx}', (0.06, D - 0.1, 0.035), (lx, 0, 0.0175), frame, bevel=0.012))
        parts.append(box(f'{p}rail{sx}', (0.04, D - 0.14, 0.04), (lx, 0, H - T - 0.03), frame, bevel=0.01))
    if tray:
        parts.append(box(f'{p}tray', (W - 0.4, 0.12, 0.07), (0, D / 2 - 0.14, H - T - 0.08), 'metal_soft', bevel=0.012))
        parts.append(cyl(f'{p}cable', 0.012, H - T - 0.1, (0.28, D / 2 - 0.12, (H - T - 0.1) / 2), 'plastic_charcoal', verts=8, bevel=0))
    return place(parts, x, y, rz)


def rack(p, x=0, y=0, rz=0, W=0.6, D=0.68, H=1.56, glass_door=False, led=None):
    """Server rack. LEDs are named <led>_NN (default rack_led_NN)."""
    led = led or 'rack_led'
    parts = [
        box(f'{p}body', (W, D, H - 0.06), (0, 0, 0.06 + (H - 0.06) / 2), 'plastic_charcoal', bevel=0.03),
        box(f'{p}plinth', (W - 0.06, D - 0.06, 0.07), (0, 0, 0.035), 'metal_dark', bevel=0.01),
        box(f'{p}cap', (W - 0.08, D - 0.08, 0.03), (0, 0, H + 0.005), 'metal_dark', bevel=0.01),
    ]
    n = 6
    step = (H - 0.3) / n
    face = -D / 2 - 0.005 + (0.03 if glass_door else 0)
    for i in range(n):
        z = 0.25 + i * step
        parts.append(box(f'{p}unit{i}', (W - 0.1, 0.03, step * 0.83), (0, face, z), 'metal_dark' if i % 2 else 'metal_soft', bevel=0.008, segments=1))
        for v in range(4):
            parts.append(box(f'{p}vent{i}{v}', (0.022, 0.006, step * 0.5), (-0.04 + v * 0.045, face - 0.017, z), 'plastic_charcoal', bevel=0))
        if not glass_door:
            parts.append(box(f'{p}handle{i}', (0.025, 0.02, step * 0.4), (W / 2 - 0.08, face - 0.023, z), 'metal_soft', bevel=0.006, segments=1))
    if glass_door:
        fz = 0.06 + (H - 0.06) / 2
        for sx in (-1, 1):
            parts.append(box(f'{p}dframe{sx}', (0.04, 0.03, H - 0.1), (sx * (W / 2 - 0.02), -D / 2 - 0.01, fz), 'metal_soft', bevel=0.008))
        parts.append(box(f'{p}dhandle', (0.02, 0.03, 0.3), (W / 2 - 0.07, -D / 2 - 0.04, fz), 'metal_soft', bevel=0.006))
    place(parts, x, y, rz)
    leds = []
    for i in range(n):
        z = 0.25 + i * step
        for j in range(2):
            # Behind a glass door the LEDs sit on the body front, clear of both the body and the glass.
            ly, ld = (-D / 2 - 0.004, 0.008) if glass_door else (face - 0.019, 0.012)
            leds.append(box(f'{led}_{i * 2 + j:02d}', (0.028, ld, 0.028), (-W / 2 + 0.1 + j * 0.05, ly, z + step * 0.2), 'led', bevel=0))
    place(leds, x, y, rz)
    if glass_door:
        pane = plane(f'{p}glass', W - 0.08, H - 0.14, (0, -D / 2 - 0.012, 0.06 + (H - 0.06) / 2), 'glass')
        place([pane], x, y, rz)
    return parts


def mug(p, x, y, z, material='mug'):
    parts = [
        lathe(f'{p}mug', [(0.001, 0), (0.035, 0), (0.042, 0.01), (0.045, 0.09), (0.04, 0.09), (0.037, 0.02), (0.001, 0.02)], (x, y, z), material, steps=12),
        torus(f'{p}mugh', 0.022, 0.007, (x + 0.05, y, z + 0.05), material, rot=(math.pi / 2, 0, 0), major_seg=10, minor_seg=5),
    ]
    return parts


def counter(p, x=0, y=0, rz=0, W=0.95, D=0.56, H=0.82, body='laminate', top='wood_honey', doors=2):
    parts = [
        box(f'{p}cabinet', (W, D - 0.04, H - 0.06), (0, 0.02, 0.04 + (H - 0.06) / 2), body, bevel=0.02),
        box(f'{p}kick', (W - 0.06, D - 0.1, 0.06), (0, 0.05, 0.03), 'wood_walnut', bevel=0.008),
        box(f'{p}counter', (W + 0.04, D + 0.02, 0.05), (0, 0, H), top, bevel=0.018),
    ]
    dw = W / doors
    for i in range(doors):
        dx = -W / 2 + dw * (i + 0.5)
        parts.append(box(f'{p}door{i}', (dw - 0.03, 0.02, H - 0.16), (dx, -D / 2 + 0.005, 0.07 + (H - 0.16) / 2), body, bevel=0.012))
        parts.append(box(f'{p}knob{i}', (0.012, 0.03, 0.12), (dx + (dw / 2 - 0.06) * (1 if i % 2 == 0 else -1), -D / 2 - 0.012, H - 0.18), 'wood_dark', bevel=0.005))
    return place(parts, x, y, rz)


def floor_lamp(p, x, y, h=1.5, shade='paper_sheet'):
    parts = [
        cyl(f'{p}lbase', 0.14, 0.03, (0, 0, 0.015), 'metal_dark', verts=20, bevel=0.01),
        cyl(f'{p}lpole', 0.015, h - 0.2, (0, 0, (h - 0.2) / 2 + 0.03), 'metal_dark', verts=8, bevel=0),
        cyl(f'{p}lshade', 0.2, 0.26, (0, 0, h - 0.08), shade, verts=20, bevel=0.01, r2=0.13),
    ]
    place(parts, x, y, 0)
    bulb = uvsphere(f'{p}_lamp_glow', 0.07, (0, 0, h - 0.2), 'lamp', seg=10, rings=6)
    place([bulb], x, y, 0)
    return parts


def stool(p, x, y, h=0.62, seat='fabric_terracotta'):
    parts = [
        cyl(f'{p}sseat', 0.17, 0.06, (0, 0, h - 0.03), seat, verts=20, bevel=0.02),
        cyl(f'{p}spole', 0.025, h - 0.06, (0, 0, (h - 0.06) / 2), 'metal_soft', verts=10, bevel=0),
        cyl(f'{p}sfoot', 0.16, 0.025, (0, 0, 0.0125), 'metal_soft', verts=20, bevel=0.008),
        torus(f'{p}sring', 0.13, 0.012, (0, 0, h * 0.35), 'metal_soft', major_seg=16, minor_seg=5),
    ]
    return place(parts, x, y, 0)
