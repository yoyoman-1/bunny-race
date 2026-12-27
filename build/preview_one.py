"""
Quick close-up preview renderer for a single named object in assets/props.glb.
Usage:
  blender -b --factory-startup --python build/preview_one.py -- Prop_Carrot
Writes build/check_<Name>_front.png and build/check_<Name>_45.png (512x512).
Only reads assets/props.glb and writes into build/ — does not touch
rabbit.py / rabbit.glb / src/.
"""
import bpy
import sys
import math
from mathutils import Vector

argv = sys.argv
idx = argv.index("--") if "--" in argv else len(argv)
args = argv[idx + 1:]
target_name = args[0] if args else "Prop_Carrot"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\Users\user\bunny-race\assets\props.glb")

target = bpy.data.objects.get(target_name)
if target is None:
    print(f"MISSING {target_name}")
    sys.exit(1)

# Remove everything else so the object renders in isolation.
for o in list(bpy.data.objects):
    if o is not target:
        bpy.data.objects.remove(o, do_unlink=True)

dims = target.dimensions
center = sum((target.matrix_world @ v.co for v in target.data.vertices), Vector()) / max(len(target.data.vertices), 1)
radius = max(dims.x, dims.y, dims.z, 0.2)
print(f"TARGET {target_name} dims={tuple(round(v,3) for v in dims)} center={tuple(round(v,3) for v in center)}")

world = bpy.data.worlds.new("W")
bpy.context.scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.68, 0.72, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0

sun_data = bpy.data.lights.new("Sun", type='SUN')
sun_data.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_data)
bpy.context.collection.objects.link(sun)
sun.rotation_euler = (math.radians(55), 0, math.radians(35))

fill_data = bpy.data.lights.new("Fill", type='SUN')
fill_data.energy = 1.2
fill = bpy.data.objects.new("Fill", fill_data)
bpy.context.collection.objects.link(fill)
fill.rotation_euler = (math.radians(110), 0, math.radians(-120))

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
bpy.context.collection.objects.link(cam)
bpy.context.scene.camera = cam
cam_data.lens = 50

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 512
sc.render.resolution_y = 512

dist = radius * 2.6 + 0.5


def shoot(azimuth_deg, elevation_deg, out_name):
    az = math.radians(azimuth_deg)
    el = math.radians(elevation_deg)
    cam.location = center + Vector((
        dist * math.cos(el) * math.sin(az),
        -dist * math.cos(el) * math.cos(az),
        dist * math.sin(el),
    ))
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = rf"C:\Users\user\bunny-race\build\{out_name}.png"
    bpy.ops.render.render(write_still=True)
    print(f"RENDER_DONE {out_name}")


shoot(0, 15, f"check_{target_name}_front")
shoot(45, 25, f"check_{target_name}_45")
