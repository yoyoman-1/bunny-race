import bpy, math
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\Users\user\bunny-race\assets\rabbit.glb")

arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
print("ARMATURE:", arm.name if arm else None)
print("ACTIONS:", [a.name for a in bpy.data.actions])

# Mute all imported NLA tracks -- otherwise their strips (all starting at
# frame 1) stack/replace on top of whatever action we assign directly below,
# and the preview would show the wrong (blended) pose.
if arm and arm.animation_data:
    for track in arm.animation_data.nla_tracks:
        track.mute = True

# ground
bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0))
gnd = bpy.context.object
m = bpy.data.materials.new("Gnd"); m.use_nodes = True
m.node_tree.nodes["Principled BSDF"].inputs[0].default_value = (0.35, 0.55, 0.25, 1)
gnd.data.materials.append(m)

w = bpy.data.worlds.new("W"); bpy.context.scene.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.6, 0.78, 1.0, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = 1.0
sd = bpy.data.lights.new("S", type='SUN'); sd.energy = 2.8
s = bpy.data.objects.new("S", sd); bpy.context.collection.objects.link(s)
s.rotation_euler = (math.radians(55), 0, math.radians(40))

cd = bpy.data.cameras.new("C"); cd.lens = 55
cam = bpy.data.objects.new("C", cd); bpy.context.collection.objects.link(cam)
bpy.context.scene.camera = cam

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 640; sc.render.resolution_y = 640
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'  # avoid AgX/Filmic distorting the color preview


def set_cam(kind):
    if kind == 'oblique':
        cam.location = (2.2, -2.6, 1.25)
        cam.rotation_euler = (math.radians(80), 0, math.radians(40))
    elif kind == 'front':
        # straight-on, looking down -Y toward the character's face, no
        # perspective skew, for checking left/right symmetry honestly.
        cam.location = (0, -3.2, 0.62)
        cam.rotation_euler = (math.radians(90), 0, 0)
    elif kind == 'side':
        cam.location = (3.0, 0.0, 0.55)
        cam.rotation_euler = (math.radians(90), 0, math.radians(90))


shots = [
    ("oblique", "Idle", 1),
    ("front",   "Idle", 1),
    ("side",    "Idle", 1),
    ("oblique", "Charge", 11),
    ("oblique", "Charge", 21),
    ("front",   "Charge", 21),
    ("oblique", "Hop", 6),
    ("oblique", "Hop", 12),
    ("oblique", "Hop", 14),
    ("oblique", "Hop", 22),
    ("oblique", "Hop", 31),
]

for cam_kind, act, frame in shots:
    a = bpy.data.actions.get(act)
    if arm and a:
        if not arm.animation_data:
            arm.animation_data_create()
        arm.animation_data.action = a
    sc.frame_set(frame)
    set_cam(cam_kind)
    sc.render.filepath = rf"C:\Users\user\bunny-race\build\r2_{cam_kind}_{act}{frame}.png"
    bpy.ops.render.render(write_still=True)
    print("SHOT", cam_kind, act, frame)
print("DONE")
