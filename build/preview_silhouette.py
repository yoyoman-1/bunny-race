import bpy, math
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\Users\user\bunny-race\assets\rabbit.glb")

arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
if arm and arm.animation_data:
    for t in arm.animation_data.nla_tracks:
        t.mute = True

# Pure white world, no ground plane -- silhouette only.
w = bpy.data.worlds.new("W"); bpy.context.scene.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = 1.0

sd = bpy.data.lights.new("S", type='SUN'); sd.energy = 3.0
s = bpy.data.objects.new("S", sd); bpy.context.collection.objects.link(s)
s.rotation_euler = (math.radians(55), 0, math.radians(40))

cd = bpy.data.cameras.new("C"); cd.lens = 55
cam = bpy.data.objects.new("C", cd); bpy.context.collection.objects.link(cam)
bpy.context.scene.camera = cam

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 640; sc.render.resolution_y = 640
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'

# Force every surface to flat black regardless of its own material --
# this is the silhouette readability test.
black = bpy.data.materials.new("SilhouetteBlack")
black.use_nodes = True
nt = black.node_tree
nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputMaterial")
emit = nt.nodes.new("ShaderNodeEmission")
emit.inputs["Color"].default_value = (0, 0, 0, 1)
emit.inputs["Strength"].default_value = 1.0
nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
bpy.context.view_layer.material_override = black


def set_cam(kind):
    if kind == 'oblique':
        cam.location = (2.2, -2.6, 1.25)
        cam.rotation_euler = (math.radians(80), 0, math.radians(40))
    elif kind == 'side':
        cam.location = (3.0, 0.0, 0.45)
        cam.rotation_euler = (math.radians(90), 0, math.radians(90))
    elif kind == 'game':
        # mobile portrait "from behind and slightly above" gameplay camera
        cam.location = (0.0, 1.8, 1.55)
        cam.rotation_euler = (math.radians(55), 0, math.radians(180))
    sc.render.resolution_x = 480
    sc.render.resolution_y = 854 if kind == 'game' else 640


shots = [("oblique", "Idle", 1), ("side", "Idle", 1), ("game", "Idle", 1),
         ("oblique", "Charge", 21)]
for kind, act, frame in shots:
    a = bpy.data.actions.get(act)
    if arm and a:
        if not arm.animation_data:
            arm.animation_data_create()
        arm.animation_data.action = a
    sc.frame_set(frame)
    set_cam(kind)
    sc.render.filepath = rf"C:\Users\user\bunny-race\build\silhouette_{kind}_{act}{frame}.png"
    bpy.ops.render.render(write_still=True)
    print("SIL_SHOT", kind, act, frame)
print("DONE")
