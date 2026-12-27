"""
Toon-shading + outline simulation preview for a single named object in
assets/props.glb. This approximates what the game will actually show
(MeshToonMaterial with a 2-3 step gradient map + an inverted-hull black
outline), instead of judging the asset from a default PBR/Eevee render.

Technique:
  - Every material is rebuilt as Diffuse BSDF -> Shader To RGB ->
    ColorRamp (Constant interpolation, 3 steps) -> Emission. Shader To RGB
    bakes the actual per-pixel lit result, and the Constant ColorRamp then
    quantizes it into flat shadow/mid/light bands — the same visual effect
    as a toon gradient-map material, without needing an external ramp
    texture.
  - Freestyle silhouette + crease lines (black, ~1.8px) approximate the
    game's inverted-hull outline shader well enough to catch the failure
    mode we actually care about here: broken/cracked outlines or stray
    lines drawn through the model caused by bad topology (unmerged
    coincident verts, inconsistent face normals, separate shells stuck to
    a surface). Freestyle draws from silhouette+mesh-boundary+crease
    edges, which is a different mechanism than inverted-hull, but it is
    driven by the same underlying things (normals, manifoldness, stray
    disconnected geometry) that break inverted-hull, so cracks/mess here
    are a reliable proxy for cracks/mess there.
  - View transform is forced to 'Standard' (raw sRGB) rather than
    Blender's default AgX/Filmic, because AgX visibly desaturates and
    flattens mid-tones in preview renders — the color the user will
    actually see in three.js corresponds to the raw base_color value
    interpreted as sRGB, not the AgX-tonemapped Eevee preview.

Usage:
  blender -b --factory-startup --python build/preview_toon_one.py -- Prop_Carrot
Writes build/toon_<Name>_front.png and build/toon_<Name>_45.png (512x512).
Only reads assets/props.glb and writes into build/.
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

for o in list(bpy.data.objects):
    if o is not target:
        bpy.data.objects.remove(o, do_unlink=True)


def toonify_material(mat):
    """Rebuild mat's node tree as a 3-step quantized toon shader, keeping
    its original base color."""
    if not mat.use_nodes:
        return
    base_col = (0.8, 0.8, 0.8)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        base_col = tuple(bsdf.inputs["Base Color"].default_value[:3])

    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emission = nt.nodes.new("ShaderNodeEmission")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = 'CONSTANT'
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*(min(c * 0.40, 1.0) for c in base_col), 1.0)
    ramp.color_ramp.elements[1].position = 0.55
    ramp.color_ramp.elements[1].color = (*(min(c * 1.0, 1.0) for c in base_col), 1.0)
    elem3 = ramp.color_ramp.elements.new(0.85)
    elem3.color = (*(min(c * 1.35, 1.0) for c in base_col), 1.0)
    shader2rgb = nt.nodes.new("ShaderNodeShaderToRGB")
    diffuse = nt.nodes.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = (*base_col, 1.0)
    nt.links.new(diffuse.outputs["BSDF"], shader2rgb.inputs["Shader"])
    nt.links.new(shader2rgb.outputs["Color"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], emission.inputs["Color"])
    nt.links.new(emission.outputs["Emission"], out.inputs["Surface"])


for mat in list(bpy.data.materials):
    toonify_material(mat)

dims = target.dimensions
center = sum((target.matrix_world @ v.co for v in target.data.vertices), Vector()) / max(len(target.data.vertices), 1)
radius = max(dims.x, dims.y, dims.z, 0.2)
print(f"TARGET {target_name} dims={tuple(round(v,3) for v in dims)} center={tuple(round(v,3) for v in center)}")

world = bpy.data.worlds.new("W")
bpy.context.scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.70, 0.78, 0.82, 1)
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
sc.view_settings.view_transform = 'Standard'  # raw sRGB, not AgX

# --- Freestyle outline (approximates the game's inverted-hull outline) ---
sc.render.use_freestyle = True
vl = bpy.context.view_layer
vl.use_freestyle = True
fs = vl.freestyle_settings
if len(fs.linesets) == 0:
    fs.linesets.new("Lines")
lineset = fs.linesets[0]
lineset.select_silhouette = True
lineset.select_border = True
lineset.select_crease = True
lineset.select_edge_mark = False
if lineset.linestyle is None:
    lineset.linestyle = bpy.data.linestyles.new("ToonOutline")
linestyle = lineset.linestyle
linestyle.color = (0.0, 0.0, 0.0)
linestyle.thickness = 1.8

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


shoot(0, 15, f"toon_{target_name}_front")
shoot(45, 25, f"toon_{target_name}_45")
