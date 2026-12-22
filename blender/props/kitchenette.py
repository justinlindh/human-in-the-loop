'''Garage kitchenette: a short counter with a filter machine, a kettle and mugs, beside a rounded mini fridge.'''
import os, sys, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft
from soft import front, slab

reset()
parts = soft.counter('c_', -0.25, 0, W=1.0, body='plastic_white', top='wood_light', doors=2)
top = 0.845
parts += soft.drip_maker('d_', -0.45, 0.03, top, body='plastic_charcoal')
# Kettle: a squat pot with a spout toward the mugs and a hooped handle.
KX, KY = -0.05, 0.05
parts += [
    lathe('kettle', [(0.092, 0), (0.108, 0.02), (0.112, 0.06), (0.096, 0.13), (0.06, 0.172), (0.001, 0.18)], (KX, KY, top), 'fabric_mustard', steps=16),
    uvsphere('kettle_knob', 0.018, (KX, KY, top + 0.19), 'wood_dark', seg=8, rings=5),
    soft.pipe('kettle_spout', [(KX + 0.08, KY - 0.02, top + 0.06), (KX + 0.135, KY - 0.03, top + 0.1), (KX + 0.155, KY - 0.035, top + 0.155)], [0.026, 0.017, 0.013], 'fabric_mustard', 60),
    soft.pipe('kettle_hoop', [(KX - 0.085, KY, top + 0.13), (KX - 0.075, KY, top + 0.225), (KX, KY, top + 0.262), (KX + 0.075, KY, top + 0.225), (KX + 0.085, KY, top + 0.13)], [0.011, 0.012, 0.014, 0.012, 0.011], 'plastic_charcoal', 84, k=0.02),
]
parts += soft.mug('m1', 0.16, -0.1, top) + soft.mug('m2', 0.02, -0.13, top, material='fabric_teal')
FX = 0.62
parts += [
    slab('fridge', 0.56, 0.54, 0.82, 0.07, (FX, 0.02, 0.45), 'plastic_white', bevel=0.03, n=3),
    front('fridge_freezer', 0.53, 0.22, 0.05, 0.05, FX, -0.265, 0.725, 'plastic_white', bevel=0.016),
    front('fridge_door', 0.53, 0.53, 0.05, 0.05, FX, -0.265, 0.335, 'plastic_white', bevel=0.016),
    slab('fridge_feet', 0.46, 0.44, 0.04, 0.03, (FX, 0.02, 0.02), 'plastic_charcoal', bevel=0, n=2),
    front('magnet1', 0.075, 0.055, 0.012, 0.015, FX - 0.11, -0.294, 0.735, 'role_designer'),
    front('note', 0.08, 0.08, 0.006, 0.006, FX - 0.15, -0.293, 0.5, 'fabric_mustard', n=1),
]
for z, h in ((0.725, 0.12), (0.45, 0.22)):
    parts.append(front(f'fridge_handle{z}', 0.03, h, 0.03, 0.013, FX + 0.2, -0.305, z, 'metal_soft'))
parts += soft.settle(soft.squash(soft.rosette('r_', 1, pot='pot_terracotta'), 0.62, 0.62, 0.62), FX + 0.1, 0.05, 0.86)
join(parts, 'kitchenette')
export()
