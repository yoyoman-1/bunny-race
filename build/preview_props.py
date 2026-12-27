import bpy, math, sys
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\Users\user\bunny-race\assets\props.glb")

names = ["Track_Straight","Track_Curve","Prop_Carrot","Prop_MudPuddle",
         "Prop_Fence","Prop_Mushroom","Prop_FinishArch"]
# 攤開排成一列方便一次看完
x = 0.0
for n in names:
    o = bpy.data.objects.get(n)
    if not o:
        print("MISSING", n); continue
    dims = o.dimensions
    o.location = (x, 0, 0)
    x += max(dims.x, dims.z) + 2.0
    print(f"PLACED {n} dims={tuple(round(v,2) for v in dims)}")

# 燈光與環境
world = bpy.data.worlds.new("W"); bpy.context.scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.75, 1.0, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.2

sun_data = bpy.data.lights.new("Sun", type='SUN'); sun_data.energy = 4.0
sun = bpy.data.objects.new("Sun", sun_data); bpy.context.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(35))

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data); bpy.context.collection.objects.link(cam)
bpy.context.scene.camera = cam
cam.location = (x/2.0, -32, 20)
cam.rotation_euler = (math.radians(60), 0, 0)
cam_data.lens = 45

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 1600
sc.render.resolution_y = 600
sc.render.filepath = r"C:\Users\user\bunny-race\build\props_preview.png"
bpy.ops.render.render(write_still=True)
print("RENDER_DONE")
