"""
Bunny Race - procedural prop/track generation for three.js export.
Run headless:
  blender -b --factory-startup --python blender/props.py
Outputs: assets/props.glb with named objects:
  Track_Straight, Track_Curve, Prop_Carrot, Prop_MudPuddle,
  Prop_Fence, Prop_Mushroom, Prop_FinishArch
"""
import bpy
import bmesh
import math
import os
from mathutils import Matrix, Vector

# ---------------------------------------------------------------------------
# Setup / cleanup
# ---------------------------------------------------------------------------

def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for block_collection in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(block_collection):
            if block.users == 0:
                block_collection.remove(block)


def make_material(name, color, roughness=0.9, metallic=0.0):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = metallic
    return mat


# Shared materials (bright, cartoon, no textures)
MAT_ROAD = None
MAT_CURB_WHITE = None
MAT_CURB_RED = None
MAT_GRASS = None
MAT_CARROT_ORANGE = None
MAT_CARROT_GREEN = None
MAT_MUD_DARK = None
MAT_MUD_LIGHT = None
MAT_WOOD = None
MAT_WOOD_DARK = None
MAT_MUSHROOM_CAP = None
MAT_MUSHROOM_STEM = None
MAT_MUSHROOM_SPOT = None
MAT_ARCH_WHITE = None
MAT_ARCH_RED = None
MAT_ARCH_BLACK = None
MAT_ARCH_BASE = None
MAT_FLAG = None


def init_materials():
    global MAT_ROAD, MAT_CURB_WHITE, MAT_CURB_RED, MAT_GRASS, MAT_CARROT_ORANGE, MAT_CARROT_GREEN
    global MAT_MUD_DARK, MAT_MUD_LIGHT, MAT_WOOD, MAT_WOOD_DARK
    global MAT_MUSHROOM_CAP, MAT_MUSHROOM_STEM, MAT_MUSHROOM_SPOT
    global MAT_ARCH_WHITE, MAT_ARCH_RED, MAT_ARCH_BLACK, MAT_ARCH_BASE, MAT_FLAG

    # Toon-shading palette: toon quantizes lighting into 2-3 flat bands and
    # kills midtones, so every color below is pushed toward high saturation
    # and kept clearly separated in hue/value from its neighbors — pastel
    # or close-in-brightness colors would merge into mush once shaded flat.
    MAT_ROAD = make_material("Road_Tan", (0.60, 0.29, 0.11), roughness=0.95)
    MAT_CURB_WHITE = make_material("Curb_White", (0.97, 0.97, 0.95), roughness=0.7)
    MAT_CURB_RED = make_material("Curb_Red", (0.85, 0.07, 0.06), roughness=0.6)
    MAT_GRASS = make_material("Grass_Green", (0.16, 0.58, 0.16), roughness=0.95)
    MAT_CARROT_ORANGE = make_material("Carrot_Orange", (0.95, 0.32, 0.02), roughness=0.45)
    MAT_CARROT_GREEN = make_material("Carrot_Green", (0.38, 0.72, 0.08), roughness=0.65)
    MAT_MUD_DARK = make_material("Mud_Dark", (0.11, 0.07, 0.03), roughness=1.0)
    MAT_MUD_LIGHT = make_material("Mud_Light", (0.46, 0.27, 0.12), roughness=0.95)
    MAT_WOOD = make_material("Wood_Tan", (0.70, 0.43, 0.14), roughness=0.8)
    MAT_WOOD_DARK = make_material("Wood_Dark", (0.36, 0.20, 0.08), roughness=0.8)
    MAT_MUSHROOM_CAP = make_material("Mushroom_Red", (0.85, 0.05, 0.05), roughness=0.45)
    MAT_MUSHROOM_STEM = make_material("Mushroom_Cream", (0.92, 0.80, 0.45), roughness=0.6)
    MAT_MUSHROOM_SPOT = make_material("Mushroom_White", (1.0, 1.0, 1.0), roughness=0.5)
    MAT_ARCH_WHITE = make_material("Arch_White", (0.96, 0.96, 0.94), roughness=0.6)
    MAT_ARCH_RED = make_material("Arch_Red", (0.85, 0.08, 0.06), roughness=0.5)
    MAT_ARCH_BLACK = make_material("Arch_Black", (0.03, 0.03, 0.04), roughness=0.5)
    MAT_ARCH_BASE = make_material("Arch_Base_Grey", (0.40, 0.45, 0.52), roughness=0.9)
    MAT_FLAG = make_material("Flag_Yellow", (1.0, 0.75, 0.0), roughness=0.6)


def new_mesh_object(name, mat):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj, mesh


def bm_to_mesh(bm, mesh, merge_dist=1e-5):
    """Weld coincident verts, then fix normal direction, before writing to
    the mesh. This matters a lot now: the game renders a black outline via
    an inverted-hull shader (extrude the whole mesh along its own normals
    and draw it back-face-only), and that technique breaks — cracked or
    stray lines drawn through the model — wherever verts at the same
    position were left unmerged, or a face's normal points the wrong way.
    Every object goes through this before export."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge_dist)
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()


def apply_material_index(bm, faces, index):
    for f in faces:
        f.material_index = index


# ---------------------------------------------------------------------------
# Batch 1: Track_Straight, Track_Curve
# ---------------------------------------------------------------------------

def build_track_straight():
    """Straight road segment, length 10 (Blender Y axis = travel direction),
    width 8 (Blender X axis). Centered at origin, road surface top at
    Blender Z=0, curbs rise slightly above.

    IMPORTANT axis convention: all meshes in this file are modeled in
    Blender's native Z-up space (X=width/left-right, Y=forward/travel
    direction, Z=height/up). The glTF export step uses Blender's standard
    "+Y Up" conversion, which remaps Blender Z-up -> glTF Y-up automatically
    (glTF.y = blender.z, glTF.z = -blender.y, glTF.x = blender.x). So here
    "up" must be built on Z, and "forward" on Y, NOT Y-as-height, otherwise
    the exported model ends up lying on its side in three.js.

    Travel direction is +Y so segments can be chained by translating along Y
    and rotating 90 degrees around Z for curves."""
    length = 10.0
    width = 8.0
    curb_w = 0.4
    curb_h = 0.18
    road_thick = 0.1

    obj, mesh = new_mesh_object("Track_Straight", MAT_ROAD)
    obj.data.materials.append(MAT_CURB_WHITE)
    obj.data.materials.append(MAT_CURB_RED)
    bm = bmesh.new()

    hx = width / 2.0
    hy = length / 2.0

    # Road slab (top face at z=0, thickness downward)
    road_verts = [
        bm.verts.new((-hx, -hy, 0.0)),
        bm.verts.new((hx, -hy, 0.0)),
        bm.verts.new((hx, hy, 0.0)),
        bm.verts.new((-hx, hy, 0.0)),
        bm.verts.new((-hx, -hy, -road_thick)),
        bm.verts.new((hx, -hy, -road_thick)),
        bm.verts.new((hx, hy, -road_thick)),
        bm.verts.new((-hx, hy, -road_thick)),
    ]
    rv = road_verts
    road_faces = [
        bm.faces.new((rv[0], rv[1], rv[2], rv[3])),  # top
        bm.faces.new((rv[5], rv[4], rv[7], rv[6])),  # bottom
        bm.faces.new((rv[4], rv[5], rv[1], rv[0])),  # -Y end
        bm.faces.new((rv[6], rv[7], rv[3], rv[2])),  # +Y end
    ]
    apply_material_index(bm, road_faces, 0)

    def add_curb(x_center, sign):
        # Classic red/white racing kerb: split the curb strip into short
        # segments along Y, alternating material index 1 (white) / 2 (red).
        x0 = min(x_center, x_center + sign * curb_w)
        x1 = max(x_center, x_center + sign * curb_w)
        num_segs = 6
        seg_len = length / num_segs
        for s in range(num_segs):
            y0 = -hy + s * seg_len
            y1 = y0 + seg_len
            v = [
                bm.verts.new((x0, y0, 0.0)),       # 0 bottom -x -y
                bm.verts.new((x1, y0, 0.0)),       # 1 bottom +x -y
                bm.verts.new((x1, y1, 0.0)),       # 2 bottom +x +y
                bm.verts.new((x0, y1, 0.0)),       # 3 bottom -x +y
                bm.verts.new((x0, y0, curb_h)),    # 4 top -x -y
                bm.verts.new((x1, y0, curb_h)),    # 5 top +x -y
                bm.verts.new((x1, y1, curb_h)),    # 6 top +x +y
                bm.verts.new((x0, y1, curb_h)),    # 7 top -x +y
            ]
            faces = [
                bm.faces.new((v[4], v[5], v[6], v[7])),  # top
                bm.faces.new((v[1], v[0], v[3], v[2])),  # bottom
                bm.faces.new((v[0], v[4], v[7], v[3])),  # -x side
                bm.faces.new((v[1], v[2], v[6], v[5])),  # +x side
            ]
            # Only cap the two true outer ends of the whole kerb strip —
            # an interior cap between color segments would sit exactly
            # coincident with the next segment's cap after vertex welding,
            # leaving a hidden double-walled seam inside the mesh.
            if s == 0:
                faces.append(bm.faces.new((v[0], v[1], v[5], v[4])))  # -y end
            if s == num_segs - 1:
                faces.append(bm.faces.new((v[2], v[3], v[7], v[6])))  # +y end
            apply_material_index(bm, faces, 1 if s % 2 == 0 else 2)

    add_curb(hx, 1)
    add_curb(-hx, -1)

    bm_to_mesh(bm, mesh)
    return obj


def build_track_curve():
    """90-degree curve segment matching straight width (8 units).
    Centerline radius chosen so inner/outer edges stay reasonable.
    Enters at origin heading +Y, exits rotated 90 deg (heading +X) at
    the arc end point, matching Track_Straight's cross-section.
    Modeled in Blender Z-up space: X/Y are the ground plane, Z is height."""
    width = 8.0
    curb_w = 0.4
    curb_h = 0.18
    road_thick = 0.1
    hw = width / 2.0

    center_radius = 10.0  # centerline radius; outer edge = 14, inner edge = 6
    inner_r = center_radius - hw
    outer_r = center_radius + hw
    segments = 12  # 12 segments across 90 deg = smooth low-poly curve

    obj, mesh = new_mesh_object("Track_Curve", MAT_ROAD)
    obj.data.materials.append(MAT_CURB_WHITE)
    obj.data.materials.append(MAT_CURB_RED)
    bm = bmesh.new()

    # Curve pivots around point (center_radius, 0) in the ground (X,Y) plane,
    # offset so that at angle 0 the path is at local origin heading +Y,
    # sweeping toward +X.
    # Path point at angle a (0..90deg): x = center_radius - center_radius*cos(a), y = center_radius*sin(a)
    # Inner/outer edges at radius (center_radius -/+ hw) from pivot.
    pivot_x = center_radius

    def edge_point(radius, angle):
        x = pivot_x - radius * math.cos(angle)
        y = radius * math.sin(angle)
        return x, y

    top_inner = []
    top_outer = []
    bot_inner = []
    bot_outer = []
    for i in range(segments + 1):
        a = (math.pi / 2.0) * (i / segments)
        ix, iy = edge_point(inner_r, a)
        ox, oy = edge_point(outer_r, a)
        top_inner.append(bm.verts.new((ix, iy, 0.0)))
        top_outer.append(bm.verts.new((ox, oy, 0.0)))
        bot_inner.append(bm.verts.new((ix, iy, -road_thick)))
        bot_outer.append(bm.verts.new((ox, oy, -road_thick)))

    road_faces = []
    for i in range(segments):
        road_faces.append(bm.faces.new((top_inner[i], top_outer[i], top_outer[i + 1], top_inner[i + 1])))
        road_faces.append(bm.faces.new((bot_outer[i], bot_inner[i], bot_inner[i + 1], bot_outer[i + 1])))
    # end caps
    road_faces.append(bm.faces.new((bot_inner[0], bot_outer[0], top_outer[0], top_inner[0])))
    road_faces.append(bm.faces.new((bot_outer[segments], bot_inner[segments], top_inner[segments], top_outer[segments])))
    apply_material_index(bm, road_faces, 0)

    def add_curb_ring(r_near, r_far):
        """r_near = radius touching the road edge, r_far = outer edge of the
        curb strip (further from pivot than r_near, or closer — either way
        winding is derived consistently from the near/far relationship)."""
        outward = r_far > r_near  # True for the outer curb, False for inner
        top_near, top_far, bot_near, bot_far = [], [], [], []
        for i in range(segments + 1):
            a = (math.pi / 2.0) * (i / segments)
            xn, yn = edge_point(r_near, a)
            xf, yf = edge_point(r_far, a)
            top_near.append(bm.verts.new((xn, yn, 0.0)))
            top_far.append(bm.verts.new((xf, yf, 0.0)))
            bot_near.append(bm.verts.new((xn, yn, curb_h)))
            bot_far.append(bm.verts.new((xf, yf, curb_h)))

        # Alternating red/white kerb segments following the arc.
        for i in range(segments):
            seg_mat = 1 if i % 2 == 0 else 2
            seg_faces = []
            if outward:
                seg_faces.append(bm.faces.new((bot_near[i], bot_far[i], bot_far[i + 1], bot_near[i + 1])))  # top
                seg_faces.append(bm.faces.new((top_far[i], top_near[i], top_near[i + 1], top_far[i + 1])))  # bottom
                seg_faces.append(bm.faces.new((top_near[i], bot_near[i], bot_near[i + 1], top_near[i + 1])))  # near side
                seg_faces.append(bm.faces.new((top_far[i + 1], bot_far[i + 1], bot_far[i], top_far[i])))  # far side
            else:
                seg_faces.append(bm.faces.new((bot_far[i], bot_near[i], bot_near[i + 1], bot_far[i + 1])))  # top
                seg_faces.append(bm.faces.new((top_near[i], top_far[i], top_far[i + 1], top_near[i + 1])))  # bottom
                seg_faces.append(bm.faces.new((top_far[i], bot_far[i], bot_far[i + 1], top_far[i + 1])))  # far side
                seg_faces.append(bm.faces.new((top_near[i + 1], bot_near[i + 1], bot_near[i], top_near[i])))  # near side
            apply_material_index(bm, seg_faces, seg_mat)
        # end caps at the two angular ends
        if outward:
            cap_faces = [
                bm.faces.new((bot_near[0], bot_far[0], top_far[0], top_near[0])),
                bm.faces.new((bot_far[segments], bot_near[segments], top_near[segments], top_far[segments])),
            ]
        else:
            cap_faces = [
                bm.faces.new((bot_far[0], bot_near[0], top_near[0], top_far[0])),
                bm.faces.new((bot_near[segments], bot_far[segments], top_far[segments], top_near[segments])),
            ]
        apply_material_index(bm, cap_faces, 1)

    add_curb_ring(outer_r, outer_r + curb_w)
    add_curb_ring(inner_r, inner_r - curb_w)

    bm_to_mesh(bm, mesh)
    return obj


# ---------------------------------------------------------------------------
# Batch 2: Prop_Carrot, Prop_MudPuddle, Prop_Fence
# ---------------------------------------------------------------------------

def _leaf_profile(u, max_width):
    # Lanceolate (pointed-oval) leaf outline: pinched to ~0 at both ends,
    # widest a bit past the middle.
    return (max_width / 2.0) * math.sin(math.pi * u) ** 0.65


def _add_carrot_leaf(bm, base_pos, yaw, tilt, length, max_width, curve_amt, mat_index, thickness=0.03):
    """Build one leaf blade pointing up +Z locally, bending outward (+Y)
    toward the tip, then rotate it into place with yaw (around Z, to fan
    around the carrot) and tilt (around X, to lean outward from vertical).

    Given real thickness (a thin closed prism, not a single flat double-
    sided quad strip): a zero-thickness plane has no silhouette to expand
    into when the game's inverted-hull outline shader extrudes it along
    its own face normal, so it would render with no outline at all and
    look visually inconsistent next to every solid, outlined prop."""
    segs = 7
    top_l, top_r, bot_l, bot_r = [], [], [], []
    for i in range(segs):
        u = i / (segs - 1)
        hw = _leaf_profile(u, max_width)
        bend = curve_amt * (u ** 1.6)
        z = u * length
        top_l.append(bm.verts.new((-hw, bend + thickness / 2.0, z)))
        top_r.append(bm.verts.new((hw, bend + thickness / 2.0, z)))
        bot_l.append(bm.verts.new((-hw, bend - thickness / 2.0, z)))
        bot_r.append(bm.verts.new((hw, bend - thickness / 2.0, z)))

    faces = []
    for i in range(segs - 1):
        faces.append(bm.faces.new((top_l[i], top_r[i], top_r[i + 1], top_l[i + 1])))  # top
        faces.append(bm.faces.new((bot_r[i], bot_l[i], bot_l[i + 1], bot_r[i + 1])))  # bottom
        faces.append(bm.faces.new((top_r[i], bot_r[i], bot_r[i + 1], top_r[i + 1])))  # right edge
        faces.append(bm.faces.new((bot_l[i], top_l[i], top_l[i + 1], bot_l[i + 1])))  # left edge
    # Base and tip caps (both ends are already pinched to ~0 width, so
    # these close off the thin prism into a proper watertight solid).
    faces.append(bm.faces.new((bot_l[0], bot_r[0], top_r[0], top_l[0])))
    last = segs - 1
    faces.append(bm.faces.new((bot_r[last], bot_l[last], top_l[last], top_r[last])))

    apply_material_index(bm, faces, mat_index)
    for f in faces:
        f.smooth = True

    all_verts = top_l + top_r + bot_l + bot_r
    mat = Matrix.Translation(base_pos) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'X')
    bmesh.ops.transform(bm, verts=all_verts, matrix=mat)


def build_prop_carrot():
    """Carrot pickup. Floats/rotates in-game, so origin is at the object's
    center (not the base). Body is a ridged, tapered loft (circumferential
    grooves like a real carrot) in saturated orange; 5 separate leaf blades
    fan out from the top in green. Smooth shaded (organic produce)."""
    obj, mesh = new_mesh_object("Prop_Carrot", MAT_CARROT_ORANGE)
    obj.data.materials.append(MAT_CARROT_GREEN)
    bm = bmesh.new()

    root_len = 1.0
    root_max_r = 0.24
    rings = 12
    radial_segs = 10
    num_ridges = 5
    ridge_amp = 0.07

    # t=0 at the top (wide end, where leaves attach, z=0) sweeping down to
    # t=1 at the tip (point, z=-root_len).
    ring_verts = []
    for i in range(rings + 1):
        t = i / rings
        taper = (1.0 - t) ** 0.6
        window = math.sin(math.pi * t)  # 0 at both ends, keeps ends smooth
        ridge = 1.0 + ridge_amp * window * math.sin(t * num_ridges * 2.0 * math.pi)
        r = root_max_r * taper * ridge
        z = -t * root_len
        ring = []
        for k in range(radial_segs):
            a = 2.0 * math.pi * k / radial_segs
            ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
        ring_verts.append(ring)

    body_faces = []
    for i in range(rings):
        a_ring = ring_verts[i]
        b_ring = ring_verts[i + 1]
        for k in range(radial_segs):
            k2 = (k + 1) % radial_segs
            body_faces.append(bm.faces.new((a_ring[k], a_ring[k2], b_ring[k2], b_ring[k])))
    # Cap the wide top end.
    top_ring = ring_verts[0]
    top_center = bm.verts.new((0.0, 0.0, 0.0))
    cap_faces = []
    for k in range(radial_segs):
        k2 = (k + 1) % radial_segs
        cap_faces.append(bm.faces.new((top_center, top_ring[k2], top_ring[k])))
    apply_material_index(bm, body_faces, 0)
    apply_material_index(bm, cap_faces, 0)
    for f in body_faces:
        f.smooth = True

    # Leaves: 5 blades fanning out from the top of the root.
    leaf_count = 5
    for i in range(leaf_count):
        yaw = i * (2.0 * math.pi / leaf_count) + 0.25
        tilt = math.radians(22) + (i % 2) * math.radians(10)
        _add_carrot_leaf(
            bm, base_pos=(0.0, 0.0, 0.01), yaw=yaw, tilt=tilt,
            length=0.55, max_width=0.17, curve_amt=0.14, mat_index=1,
        )

    bm_to_mesh(bm, mesh)

    # Center the object origin on the combined bounding box.
    recenter_mesh_origin(obj)
    return obj


def recenter_mesh_origin(obj):
    """Shift mesh data so the bounding-box center sits at the object origin,
    then move the object back to world origin (used for props that spin/
    float where the pivot should be the geometric center)."""
    mesh = obj.data
    coords = [v.co for v in mesh.vertices]
    if not coords:
        return
    min_c = Vector((min(c.x for c in coords), min(c.y for c in coords), min(c.z for c in coords)))
    max_c = Vector((max(c.x for c in coords), max(c.y for c in coords), max(c.z for c in coords)))
    center = (min_c + max_c) / 2.0
    for v in mesh.vertices:
        v.co -= center
    mesh.update()


def build_prop_mudpuddle():
    """Mud puddle: irregular blob outline, slightly concave dark center
    (the "water"), with a raised lighter mud rim that tapers back down to
    ground level at its outer edge. Origin at base center (Z~=0)."""
    obj, mesh = new_mesh_object("Prop_MudPuddle", MAT_MUD_DARK)
    obj.data.materials.append(MAT_MUD_LIGHT)
    bm = bmesh.new()

    segments = 16
    base_r = 1.1
    # Gentle per-segment radius multiplier for a natural, non-circular blob
    # silhouette (kept mild so it reads as "irregular puddle", not a star).
    noise = [1.0, 0.90, 1.08, 0.94, 1.10, 0.88, 1.06, 0.95,
             1.09, 0.91, 1.05, 0.93, 1.07, 0.90, 1.04, 0.96]

    def r_at(i, mult):
        return base_r * noise[i % len(noise)] * mult

    center_z = -0.05    # recessed "water" center
    mid_z = -0.01       # flat puddle floor level (also slightly sunken)
    rim_z = 0.13         # raised muddy rim bump — clearly above ground
    outer_z = 0.0        # tapers back down to ground at the outer edge

    center_v = bm.verts.new((0.0, 0.0, center_z))
    mid_ring, rim_ring, outer_ring = [], [], []
    for i in range(segments):
        a = (2.0 * math.pi * i) / segments
        rm, rr, ro = r_at(i, 0.55), r_at(i, 0.92), r_at(i, 1.18)
        mid_ring.append(bm.verts.new((math.cos(a) * rm, math.sin(a) * rm, mid_z)))
        rim_ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, rim_z)))
        outer_ring.append(bm.verts.new((math.cos(a) * ro, math.sin(a) * ro, outer_z)))

    dark_faces, slope_faces = [], []
    for i in range(segments):
        j = (i + 1) % segments
        dark_faces.append(bm.faces.new((center_v, mid_ring[i], mid_ring[j])))
        slope_faces.append(bm.faces.new((mid_ring[i], rim_ring[i], rim_ring[j], mid_ring[j])))
        slope_faces.append(bm.faces.new((rim_ring[i], outer_ring[i], outer_ring[j], rim_ring[j])))
    apply_material_index(bm, dark_faces, 0)
    apply_material_index(bm, slope_faces, 1)

    # Smooth the sunken "water" center, but keep the rim bump's two slope
    # bands flat-shaded so the raised lip reads as a clear faceted ridge
    # instead of blending invisibly into the ground.
    for f in dark_faces:
        f.smooth = True

    bm_to_mesh(bm, mesh)
    return obj


def build_prop_fence():
    """Wood fence segment: two posts + two horizontal rails, repeatable
    along X. Origin at base center (Z=0), footprint roughly 2 wide."""
    obj, mesh = new_mesh_object("Prop_Fence", MAT_WOOD)
    obj.data.materials.append(MAT_WOOD_DARK)
    bm = bmesh.new()

    post_w = 0.12
    post_h = 0.9
    span = 2.0
    rail_h = 0.08
    rail_depth = 0.06

    def add_box(cx, cy, cz, sx, sy, sz, mat_index):
        verts = [
            bm.verts.new((cx - sx / 2, cy - sy / 2, cz - sz / 2)),
            bm.verts.new((cx + sx / 2, cy - sy / 2, cz - sz / 2)),
            bm.verts.new((cx + sx / 2, cy + sy / 2, cz - sz / 2)),
            bm.verts.new((cx - sx / 2, cy + sy / 2, cz - sz / 2)),
            bm.verts.new((cx - sx / 2, cy - sy / 2, cz + sz / 2)),
            bm.verts.new((cx + sx / 2, cy - sy / 2, cz + sz / 2)),
            bm.verts.new((cx + sx / 2, cy + sy / 2, cz + sz / 2)),
            bm.verts.new((cx - sx / 2, cy + sy / 2, cz + sz / 2)),
        ]
        v = verts
        faces = [
            bm.faces.new((v[4], v[5], v[6], v[7])),
            bm.faces.new((v[1], v[0], v[3], v[2])),
            bm.faces.new((v[0], v[1], v[5], v[4])),
            bm.faces.new((v[2], v[3], v[7], v[6])),
            bm.faces.new((v[0], v[4], v[7], v[3])),
            bm.faces.new((v[1], v[2], v[6], v[5])),
        ]
        apply_material_index(bm, faces, mat_index)

    half_span = span / 2.0
    add_box(-half_span + post_w / 2, 0.0, post_h / 2.0, post_w, post_w, post_h, 1)
    add_box(half_span - post_w / 2, 0.0, post_h / 2.0, post_w, post_w, post_h, 1)
    add_box(0.0, 0.0, post_h * 0.68, span - post_w, rail_depth, rail_h, 0)
    add_box(0.0, 0.0, post_h * 0.32, span - post_w, rail_depth, rail_h, 0)

    bm_to_mesh(bm, mesh)
    return obj


# ---------------------------------------------------------------------------
# Batch 3: Prop_Mushroom, Prop_FinishArch
# ---------------------------------------------------------------------------

def build_prop_mushroom():
    """Decorative mushroom, enlarged for visibility (~1.1 total height).
    Thick cream stem + a tall, properly rounded red dome cap with an
    overhanging rim lip. White spots are NOT separate stuck-on geometry
    (that broke the inverted-hull outline shader into a mess of stray
    rings) — they are small clusters of the dome's own surface quads
    recolored white, so the mushroom stays one continuous watertight
    shell with consistent outward normals. Smooth shaded (organic).
    Origin at base center (Z=0)."""
    obj, mesh = new_mesh_object("Prop_Mushroom", MAT_MUSHROOM_STEM)
    obj.data.materials.append(MAT_MUSHROOM_CAP)
    obj.data.materials.append(MAT_MUSHROOM_SPOT)
    bm = bmesh.new()

    stem_r_top = 0.17
    stem_r_bottom = 0.21
    stem_h = 0.60
    cap_r = 0.55
    dome_h = 0.50          # vertical scale of the dome (true-ish hemisphere)
    lip_r_mult = 1.08
    lip_drop = 0.05
    rings = 8              # more rings/segments than before: smoother
    cap_segments = 18      # silhouette, and fine enough grid for spot cells

    # --- Stem -------------------------------------------------------
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=10,
        radius1=stem_r_bottom, radius2=stem_r_top, depth=stem_h,
        matrix=Matrix.Translation((0, 0, stem_h / 2.0)),
    )
    apply_material_index(bm, bm.faces, 0)
    for f in bm.faces:
        f.smooth = True

    # --- Cap: domed loft with an overhanging rim lip -----------------
    cap_base_z = stem_h * 0.94

    lip_ring = []
    rim_ring = []
    for k in range(cap_segments):
        a = 2.0 * math.pi * k / cap_segments
        r_lip = cap_r * lip_r_mult
        lip_ring.append(bm.verts.new((math.cos(a) * r_lip, math.sin(a) * r_lip, cap_base_z - lip_drop)))
        rim_ring.append(bm.verts.new((math.cos(a) * cap_r, math.sin(a) * cap_r, cap_base_z)))

    lip_faces = []
    for k in range(cap_segments):
        k2 = (k + 1) % cap_segments
        lip_faces.append(bm.faces.new((lip_ring[k], rim_ring[k], rim_ring[k2], lip_ring[k2])))

    # Build the dome ring-by-ring, keeping a 2D grid of the resulting
    # quad/tri faces (band index x segment index) so a handful of cells
    # can be recolored white afterwards for the "spot" pattern.
    ring_list = [rim_ring]
    for i in range(1, rings):
        t = i / rings
        phi = t * (math.pi / 2.0)
        r = cap_r * math.cos(phi)
        z = cap_base_z + dome_h * math.sin(phi)
        ring = []
        for k in range(cap_segments):
            a = 2.0 * math.pi * k / cap_segments
            ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
        ring_list.append(ring)
    apex_vert = bm.verts.new((0.0, 0.0, cap_base_z + dome_h))

    band_faces = []
    for band_i in range(rings):
        row = []
        ring_a = ring_list[band_i]
        if band_i < rings - 1:
            ring_b = ring_list[band_i + 1]
            for k in range(cap_segments):
                k2 = (k + 1) % cap_segments
                row.append(bm.faces.new((ring_a[k], ring_a[k2], ring_b[k2], ring_b[k])))
        else:
            for k in range(cap_segments):
                k2 = (k + 1) % cap_segments
                row.append(bm.faces.new((ring_a[k], ring_a[k2], apex_vert)))
        band_faces.append(row)

    all_cap_faces = lip_faces + [f for row in band_faces for f in row]
    apply_material_index(bm, all_cap_faces, 1)
    for f in all_cap_faces:
        f.smooth = True

    # --- Spots: recolor small 2x2 cell clusters of the dome surface ---
    # itself (band index, starting segment index) — flush with the cap,
    # zero extra geometry, so the outline shader sees one clean shell.
    spot_cells = [(2, 1), (3, 6), (2, 10), (4, 14), (3, 3), (5, 9)]
    for band_i, k_start in spot_cells:
        for di in range(2):
            for dk in range(2):
                bi = band_i + di
                kk = (k_start + dk) % cap_segments
                if 0 <= bi < rings:
                    band_faces[bi][kk].material_index = 2

    bm_to_mesh(bm, mesh)
    return obj


def build_prop_finish_arch():
    """Finish-line arch: two posts on grey base plinths + a red crossbeam +
    a black/white checkered banner hanging just below the beam, plus
    pennant flags along the beam and a flag at the top of each post.
    Spans the track width (8 units) so it can sit directly over
    Track_Straight. Origin at base center (Z=0). Hard-surface structure,
    kept flat shaded.

    Everything here is either a genuine closed box or a thin (but real)
    prism — nothing is a zero-thickness plane and nothing is a separate
    shell sitting proud of another surface. Both matter for the game's
    inverted-hull outline shader: a flat double-sided triangle has no
    silhouette to expand into (it would render with no visible outline at
    all), and a thin box glued on top of another surface gets its own
    separate outline ring drawn around it, which reads as clutter. The
    checker banner is therefore built as one box whose front/back faces
    are directly subdivided into a black/white grid, not little raised
    boxes glued onto a backing panel."""
    obj, mesh = new_mesh_object("Prop_FinishArch", MAT_ARCH_WHITE)
    obj.data.materials.append(MAT_ARCH_RED)    # 1
    obj.data.materials.append(MAT_FLAG)        # 2
    obj.data.materials.append(MAT_ARCH_BLACK)  # 3
    obj.data.materials.append(MAT_ARCH_BASE)   # 4
    bm = bmesh.new()

    span = 9.0          # a bit wider than the 8-unit road
    post_size = 0.3
    post_h = 4.2
    beam_h = 0.5
    beam_depth = 0.4
    half_span = span / 2.0

    def add_box(cx, cy, cz, sx, sy, sz, mat_index):
        verts = [
            bm.verts.new((cx - sx / 2, cy - sy / 2, cz - sz / 2)),
            bm.verts.new((cx + sx / 2, cy - sy / 2, cz - sz / 2)),
            bm.verts.new((cx + sx / 2, cy + sy / 2, cz - sz / 2)),
            bm.verts.new((cx - sx / 2, cy + sy / 2, cz - sz / 2)),
            bm.verts.new((cx - sx / 2, cy - sy / 2, cz + sz / 2)),
            bm.verts.new((cx + sx / 2, cy - sy / 2, cz + sz / 2)),
            bm.verts.new((cx + sx / 2, cy + sy / 2, cz + sz / 2)),
            bm.verts.new((cx - sx / 2, cy + sy / 2, cz + sz / 2)),
        ]
        v = verts
        faces = [
            bm.faces.new((v[4], v[5], v[6], v[7])),
            bm.faces.new((v[1], v[0], v[3], v[2])),
            bm.faces.new((v[0], v[1], v[5], v[4])),
            bm.faces.new((v[2], v[3], v[7], v[6])),
            bm.faces.new((v[0], v[4], v[7], v[3])),
            bm.faces.new((v[1], v[2], v[6], v[5])),
        ]
        apply_material_index(bm, faces, mat_index)
        return faces

    def add_checker_panel(cx, cz, width, height, depth, cols, rows, mat_a, mat_b):
        """A single closed box whose front (+Y) and back (-Y) faces are
        each subdivided into a cols x rows checker grid (flush with the
        surface — no separate boxes), with a thin white trim around the
        four edges tying front and back into one watertight shell."""
        half_w = width / 2.0
        bottom = cz - height / 2.0
        y_front = depth / 2.0
        y_back = -depth / 2.0

        def grid(y):
            g = []
            for r in range(rows + 1):
                z = bottom + height * (r / rows)
                row = [bm.verts.new((cx - half_w + width * (c / cols), y, z)) for c in range(cols + 1)]
                g.append(row)
            return g

        front = grid(y_front)
        back = grid(y_back)

        for r in range(rows):
            for c in range(cols):
                mat = mat_b if (r + c) % 2 == 1 else mat_a
                f_front = bm.faces.new((front[r][c], front[r][c + 1], front[r + 1][c + 1], front[r + 1][c]))
                f_back = bm.faces.new((back[r][c + 1], back[r][c], back[r + 1][c], back[r + 1][c + 1]))
                f_front.material_index = mat
                f_back.material_index = mat

        trim = []
        for c in range(cols):
            trim.append(bm.faces.new((back[0][c], back[0][c + 1], front[0][c + 1], front[0][c])))
            trim.append(bm.faces.new((front[rows][c], front[rows][c + 1], back[rows][c + 1], back[rows][c])))
        for r in range(rows):
            trim.append(bm.faces.new((back[r][0], back[r + 1][0], front[r + 1][0], front[r][0])))
            trim.append(bm.faces.new((front[r][cols], front[r + 1][cols], back[r + 1][cols], back[r][cols])))
        apply_material_index(bm, trim, mat_a)

    def add_flag_prism(pts_xz, cy, thickness, mat_index):
        """A thin closed triangular prism (not a flat double-sided plane)
        so it gets a proper inverted-hull outline in-game."""
        front = [bm.verts.new((x, cy + thickness / 2.0, z)) for (x, z) in pts_xz]
        back = [bm.verts.new((x, cy - thickness / 2.0, z)) for (x, z) in pts_xz]
        faces = [bm.faces.new(front), bm.faces.new(list(reversed(back)))]
        n = len(pts_xz)
        for i in range(n):
            j = (i + 1) % n
            faces.append(bm.faces.new((front[i], front[j], back[j], back[i])))
        apply_material_index(bm, faces, mat_index)
        return faces

    post_x = (-half_span + post_size / 2, half_span - post_size / 2)

    # Base plinths (grey), one under each post.
    base_w = 0.55
    base_h = 0.35
    for px in post_x:
        add_box(px, 0.0, base_h / 2.0, base_w, base_w, base_h, 4)

    # Posts (white), left and right of the track.
    for px in post_x:
        add_box(px, 0.0, post_h / 2.0, post_size, post_size, post_h, 0)

    # Crossbeam (red), spanning the top.
    add_box(0.0, 0.0, post_h - beam_h / 2.0, span, beam_depth, beam_h, 1)

    # Checkered banner hanging just below the crossbeam.
    banner_w = span - 1.6
    banner_h = 1.1
    banner_depth = 0.08
    banner_top_z = post_h - beam_h - 0.04
    banner_bottom_z = banner_top_z - banner_h
    banner_center_z = (banner_top_z + banner_bottom_z) / 2.0
    add_checker_panel(0.0, banner_center_z, banner_w, banner_h, banner_depth, cols=8, rows=3, mat_a=0, mat_b=3)

    # Small pennant flags along the beam for extra visibility (thin
    # triangular prisms, not flat triangles).
    flag_count = 5
    flag_w = 0.35
    flag_h = 0.45
    for i in range(flag_count):
        fx = -half_span + 0.6 + i * ((span - 1.2) / (flag_count - 1))
        fz = post_h + 0.02
        pts = [(fx - flag_w / 2, fz), (fx + flag_w / 2, fz), (fx, fz - flag_h)]
        add_flag_prism(pts, 0.0, 0.04, 2)

    # Flag at the top of each post, pointing outward.
    top_flag_w = 0.5
    top_flag_h = 0.38
    for side, px in ((-1, post_x[0]), (1, post_x[1])):
        fz_top = post_h + 0.15
        pts = [(px, fz_top), (px, fz_top - top_flag_h), (px + side * top_flag_w, fz_top - top_flag_h * 0.4)]
        add_flag_prism(pts, 0.0, 0.04, 1 if side < 0 else 2)

    bm_to_mesh(bm, mesh)
    return obj


def report_dims(obj):
    verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    xs = [v.x for v in verts]
    ys = [v.y for v in verts]
    zs = [v.z for v in verts]
    print(f"[DIM] {obj.name}: X {min(xs):.2f}..{max(xs):.2f} (w={max(xs)-min(xs):.2f})  "
          f"Y {min(ys):.2f}..{max(ys):.2f} (d={max(ys)-min(ys):.2f})  "
          f"Z(up) {min(zs):.2f}..{max(zs):.2f} (h={max(zs)-min(zs):.2f})  tris~{len(obj.data.polygons)}")


def export_glb():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    project_root = os.path.dirname(script_dir)
    out_dir = os.path.join(project_root, "assets")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "props.glb")

    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_materials='EXPORT',
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    size = os.path.getsize(out_path)
    print(f"[EXPORT] wrote {out_path} ({size} bytes)")


def main():
    clear_scene()
    init_materials()

    t1 = build_track_straight()
    t2 = build_track_curve()
    p1 = build_prop_carrot()
    p2 = build_prop_mudpuddle()
    p3 = build_prop_fence()
    p4 = build_prop_mushroom()
    p5 = build_prop_finish_arch()

    total_faces = 0
    for o in (t1, t2, p1, p2, p3, p4, p5):
        report_dims(o)
        nfaces = len(o.data.polygons)
        total_faces += nfaces
        print(f"[OK] built {o.name} faces={nfaces}")
    print(f"[TOTAL] polygon faces (pre-triangulation) = {total_faces}")

    export_glb()


if __name__ == "__main__":
    main()
