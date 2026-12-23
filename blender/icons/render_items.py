"""Renders every .glb in a folder to a .png beside it, and any pictures of topics.py named after it, in the
interface kit's style: matt moulded plastic, no outline, lit from the upper left, seen a little from above,
on a clear background. Run by items.mjs.

blender -b --factory-startup -P blender/icons/render_items.py -- <folder> [cat.notes,size.small]
"""
import math
import os
import sys

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib')]
import bpy
from mathutils import Vector
import topics

SIZE = 512
SAMPLES = 96
PAD = 0.05                 # share of the frame left clear, both sides together
VIEW = (40, 30)            # camera yaw and pitch, degrees
# Flat things with their face to the front read better from nearer in front.
VIEWS = {'whiteboard_wall': (28, 20), 'monitoring_wall': (30, 22), 'whiteboard': (32, 22), 'bookshelf': (36, 24), 'library': (36, 24),
         'trophy_case': (34, 22), 'plant_wall': (34, 22), 'retail_shelf': (34, 24), 'server_rack': (36, 26), 'noc': (32, 26)}
GLOW = {'screen_blue': '#62b4ff', 'screen_cyan': '#6fe6f2', 'screen_pink': '#ff8fc4', 'screen_basic': '#6fe6f2',
        'led_green': '#3ee07a', 'led_amber': '#ffb238', 'led_red': '#ff5a4d', 'lamp_warm': '#ffcf96'}


def linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(h):
    return [linear(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5)]


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except TypeError:
            continue
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            s.cycles.device = 'GPU'
            break
    s.render.resolution_x = s.render.resolution_y = SIZE
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('sky')
    w.use_nodes = True
    s.world = w
    sky = w.node_tree.nodes['Background']
    sky.inputs['Color'].default_value = (*rgb('#f4f0ff'), 1)
    sky.inputs['Strength'].default_value = 0.72


def finish(material):
    b = material.node_tree and material.node_tree.nodes.get('Principled BSDF')
    if not b:
        return
    name = material.name.split('.')[0].replace('pal_', '')
    b.inputs['Roughness'].default_value = 0.55
    b.inputs['Metallic'].default_value = 0
    b.inputs['Specular IOR Level'].default_value = 0.35
    if name.startswith('glow_') or name in ('screen', 'screen_basic'):
        c = (*rgb(GLOW.get(name.replace('glow_', ''), GLOW['screen_blue'])), 1)
        b.inputs['Base Color'].default_value = c
        b.inputs['Emission Color'].default_value = c
        b.inputs['Emission Strength'].default_value = 0.55
    if 'glass' in name and 'frame' not in name:
        b.inputs['Alpha'].default_value = 0.12 if 'clear' in name else 0.22


def sun(energy, toward, soft, color):
    light = bpy.data.lights.new('sun', 'SUN')
    light.energy = energy
    light.angle = math.radians(soft)
    light.color = rgb(color)
    o = bpy.data.objects.new('sun', light)
    bpy.context.collection.objects.link(o)
    o.rotation_euler = toward.to_track_quat('Z', 'Y').to_euler()


def camera(view):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ v.co for o in bpy.context.scene.objects if o.type == 'MESH' for v in o.data.vertices]
    yaw, pitch = [math.radians(a) for a in view]
    d = Vector((math.cos(pitch) * math.sin(yaw), -math.cos(pitch) * math.cos(yaw), math.sin(pitch)))
    lens = bpy.data.cameras.new('camera')
    lens.type = 'ORTHO'
    cam = bpy.data.objects.new('camera', lens)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.location = sum(pts, Vector()) / len(pts) + d * 20
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()
    seen = [cam.matrix_world.inverted() @ p for p in pts]
    xs, ys = [p.x for p in seen], [p.y for p in seen]
    lens.ortho_scale = max(max(xs) - min(xs), max(ys) - min(ys)) * (1 + PAD)
    turn = cam.matrix_world.to_3x3()
    cam.location = cam.matrix_world @ Vector(((max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, 0))
    return turn


def picture(path, view):
    for m in bpy.data.materials:
        finish(m)
    # The lights hang from the camera, so every picture is lit from its own upper left.
    turn = camera(view)
    sun(2.6, turn @ Vector((-0.75, 1.0, 0.8)), 35, '#fff6e8')
    sun(0.55, turn @ Vector((1, 0.1, 0.7)), 60, '#dfe6ff')
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    folder, *named = sys.argv[sys.argv.index('--') + 1:]
    for f in sorted(os.listdir(folder)):
        if not f.endswith('.glb'):
            continue
        name = f[:-4]
        setup()
        bpy.ops.import_scene.gltf(filepath=os.path.join(folder, f))
        picture(os.path.join(folder, f'{name}.png'), VIEWS.get(name, VIEW))
    for name in named[0].split(',') if named else []:
        setup()
        getattr(topics, name.replace('.', '_', 1))()
        # The camera frames mesh corners, so bars and round edges become plain meshes first.
        bpy.ops.object.select_all(action='SELECT')
        bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
        bpy.ops.object.convert(target='MESH')
        picture(os.path.join(folder, f'{name}.png'), topics.VIEWS.get(name, VIEW))


main()
