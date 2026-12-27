import bpy, time, sys, math
mode = sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\Users\user\bunny-race\assets\rabbit.glb")
bpy.ops.mesh.primitive_plane_add(size=20)
w = bpy.data.worlds.new("W"); bpy.context.scene.world = w
w.use_nodes=True; w.node_tree.nodes["Background"].inputs[1].default_value=1.5
sd=bpy.data.lights.new("S",type='SUN'); sd.energy=5
s=bpy.data.objects.new("S",sd); bpy.context.collection.objects.link(s)
s.rotation_euler=(math.radians(50),0,math.radians(30))
cd=bpy.data.cameras.new("C"); c=bpy.data.objects.new("C",cd)
bpy.context.collection.objects.link(c); bpy.context.scene.camera=c
c.location=(2.0,-2.4,1.2); c.rotation_euler=(math.radians(78),0,math.radians(40))
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.cycles.samples=128
prefs=bpy.context.preferences.addons["cycles"].preferences
if mode=="gpu":
    prefs.compute_device_type='OPTIX'; prefs.get_devices()
    for d in prefs.devices: d.use = (d.type=='OPTIX')
    sc.cycles.device='GPU'
else:
    sc.cycles.device='CPU'
sc.render.resolution_x=960; sc.render.resolution_y=960
sc.render.filepath=rf"C:\Users\user\bunny-race\build\bench_{mode}.png"
t=time.time(); bpy.ops.render.render(write_still=True)
print(f"BENCH {mode.upper()} {time.time()-t:.1f}s")
