"""
Low-poly cartoon rabbit character generator for a mobile racing/hopping game.
Run headless:
  blender -b --factory-startup --python blender/rabbit.py
Builds in ordered stages (BATCH markers) so each stage can be validated
independently during development.
"""
import bpy
import bmesh
import math

# ---------------------------------------------------------------------------
# Orientation convention used throughout this script:
#   Blender (Z-up):  character faces -Y (nose points -Y), up is +Z,
#                     feet rest on Z=0.
#   Blender's glTF exporter converts Z-up -> Y-up via (x, y, z) -> (x, z, -y).
#   So in the exported GLB / three.js scene: nose points toward +Z,
#   tail toward -Z, up is +Y, feet rest exactly on Y=0.
# ---------------------------------------------------------------------------
FORWARD_NOTE = "Blender -Y forward / Z-up  ->  glTF/three.js +Z forward / Y-up (feet at Y=0)"

# Colors: warm cream/tan fur with a darker back and lighter belly/paws/tail,
# saturated pink inner ears, dark eyes. No image textures.
FUR_DARK = (0.60, 0.40, 0.22, 1.0)
FUR_LIGHT = (0.96, 0.90, 0.80, 1.0)
INNER_EAR = (0.86, 0.22, 0.36, 1.0)
EYE_COLOR = (0.04, 0.03, 0.035, 1.0)


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.actions):
        for block in list(coll):
            if block.users == 0:
                coll.remove(block)


def make_material(name, color, roughness=0.9):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def apply_transform(obj):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)


def add_sphere(name, loc, radius, segments=10, rings=8, scale=(1, 1, 1), mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_cone(name, loc, radius1, radius2, depth, segments=8, scale=(1, 1, 1), rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_cone_add(vertices=segments, radius1=radius1, radius2=radius2,
                                     depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_cylinder(name, loc, radius, depth, segments=8, scale=(1, 1, 1), rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=depth,
                                         location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def pair(create_fn, basename, loc, *args, **kwargs):
    """Create a mirrored L/R pair. Mirrors only the X coordinate of loc;
    all rotations in this rig only ever use the X (pitch) component, which
    is symmetric and must NOT be sign-flipped between L and R (both bones
    share an identical local frame since their head/tail deltas only ever
    differ in X)."""
    left = create_fn(basename + 'L', loc, *args, **kwargs)
    mirrored_loc = (-loc[0], loc[1], loc[2])
    right = create_fn(basename + 'R', mirrored_loc, *args, **kwargs)
    return left, right


def split_sphere_two_tone(obj, mat_top, mat_bottom, z_threshold=-0.05):
    """Assign mat_bottom to faces whose center local Z < z_threshold
    (belly/underside), mat_top to the rest (back/top)."""
    obj.data.materials.append(mat_top)
    obj.data.materials.append(mat_bottom)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        center_z = sum(v.co.z for v in f.verts) / len(f.verts)
        f.material_index = 1 if center_z < z_threshold else 0
    bm.to_mesh(obj.data)
    bm.free()


# =============================================================================
# BATCH 1: body modeling
# =============================================================================
def build_body_parts():
    """Chibi/Q-version proportions for a toon-shaded, outlined character:
    the silhouette is what reads (internal shading detail does not), so the
    head is enlarged, eyes sit low/forward (baby-face), back feet are big
    and splayed outward (classic bunny crouch silhouette), the torso is
    round rather than elongated, and ears are thick with rounded tips
    instead of pointy cones. All limbs overlap deep into the torso so an
    inverted-hull outline never breaks into separate rings per part."""
    mat_dark = make_material("FurDark", FUR_DARK)
    mat_light = make_material("FurLight", FUR_LIGHT)
    mat_ear = make_material("InnerEar", INNER_EAR)
    mat_eye = make_material("Eye", EYE_COLOR)

    parts = {}

    # ---- Torso (two-tone: tan back, cream belly), round and compact ----
    # Elongated front-to-back rather than near-spherical: at 1.20/1.15 the
    # torso read as one more ball in a pile of balls, which is exactly how
    # the rabbit looked at race distance.
    spine = add_sphere('Spine', (0, 0.0, 0.27), 0.175, segments=12, rings=10,
                        scale=(1.10, 1.45, 0.95))
    split_sphere_two_tone(spine, mat_dark, mat_light, z_threshold=-0.04)
    parts['Spine'] = spine

    # ---- Head: big, dominant (chibi), overlaps deep into the chest ----
    parts['Head'] = add_sphere('Head', (0, -0.23, 0.44), 0.215, segments=14, rings=12,
                                scale=(1.0, 1.0, 0.92), mat=mat_dark)
    parts['Muzzle'] = add_sphere('Muzzle', (0, -0.44, 0.40), 0.085, segments=8, rings=6,
                                  scale=(1.0, 0.8, 0.75), mat=mat_light)
    parts['NoseTip'] = add_sphere('NoseTip', (0, -0.50, 0.405), 0.030, segments=6, rings=4, mat=mat_eye)
    # big, low, forward eyes for a baby-face look
    eL, eR = pair(add_sphere, 'Eye', (0.105, -0.40, 0.44), 0.046, segments=8, rings=6,
                  scale=(1.0, 0.85, 1.0), mat=mat_eye)
    parts['EyeL'], parts['EyeR'] = eL, eR

    # ---- Ears ----
    # The player stares at this rabbit from behind for the entire race, so the
    # ears ARE the silhouette. They used to be thin round cylinders (radius
    # 0.052, no flattening), which from the back read as two matchsticks. Real
    # rabbit ears are long flat paddles held in a V: flatten in Y, lengthen,
    # and splay outward so the two ears are distinguishable against the sky.
    #
    # Built explicitly rather than through pair(): the splay is a rotation
    # about Y, and unlike the pure-X pitch pair() is documented for, a Y roll
    # MUST have its sign flipped between left and right to mirror.
    EAR_TILT = math.radians(12)      # outward splay
    EAR_LEN = 0.50
    EAR_R = 0.058
    EAR_X, EAR_Y, EAR_BASE_Z = 0.092, -0.15, 0.46
    EAR_FLAT = (1.55, 0.46, 1.0)     # wide across, thin front-to-back
    dx = math.sin(EAR_TILT) * EAR_LEN / 2.0
    dz = math.cos(EAR_TILT) * EAR_LEN / 2.0
    shaft_x, shaft_z = EAR_X + dx, EAR_BASE_Z + dz
    tip_x, tip_z = EAR_X + 2 * dx, EAR_BASE_Z + 2 * dz

    for side, sx in (('L', 1.0), ('R', -1.0)):
        parts['EarShaft' + side] = add_cylinder(
            'EarShaft' + side, (sx * shaft_x, EAR_Y, shaft_z), EAR_R, EAR_LEN,
            segments=10, rot=(0, sx * EAR_TILT, 0), scale=EAR_FLAT, mat=mat_dark)
        parts['EarCap' + side] = add_sphere(
            'EarCap' + side, (sx * tip_x, EAR_Y, tip_z), EAR_R,
            segments=10, rings=8, scale=(EAR_FLAT[0], EAR_FLAT[1], 1.25), mat=mat_dark)
        # Inner ear sits proud of the front face of the paddle.
        parts['EarInner' + side] = add_sphere(
            'EarInner' + side, (sx * (shaft_x + dx * 0.25), EAR_Y - EAR_R * 0.46, shaft_z + dz * 0.15),
            EAR_R, segments=8, rings=6,
            scale=(0.95, 0.22, EAR_LEN / EAR_R * 0.30), mat=mat_ear)

    # ---- Tail (pale, overlaps into the rear of the torso) ----
    parts['Tail'] = add_sphere('Tail', (0, 0.225, 0.295), 0.128, segments=12, rings=10, mat=mat_light)

    # ---- Front legs: tapered arm buried into the chest + pale paw ----
    armL, armR = pair(add_cone, 'Arm', (0.095, -0.14, 0.11), 0.05, 0.06, 0.22,
                       segments=10, mat=mat_dark)
    parts['ArmL'], parts['ArmR'] = armL, armR
    pawL, pawR = pair(add_sphere, 'Paw', (0.095, -0.16, 0.025), 0.048,
                       segments=8, rings=6, scale=(1.0, 1.3, 0.55), mat=mat_light)
    parts['PawL'], parts['PawR'] = pawL, pawR

    # ---- Back legs: haunch (thigh) + shin + BIG splayed foot. The haunch
    # is a big rounded blob deeply fused into the torso; the foot is large
    # and yawed outward for the classic crouching-bunny silhouette. ----
    # Was radius 0.150 against a 0.175 torso - near-equal masses fused into one
    # lumpy mass. Smaller and pushed back/out so the hind legs read as legs.
    haunchL, haunchR = pair(add_sphere, 'Haunch', (0.152, 0.085, 0.215), 0.132,
                             segments=12, rings=10, scale=(0.95, 1.30, 1.18), mat=mat_dark)
    parts['HaunchL'], parts['HaunchR'] = haunchL, haunchR
    shinL, shinR = pair(add_cone, 'Shin', (0.14, 0.045, 0.075), 0.07, 0.047, 0.12,
                         segments=10, rot=(math.radians(-15), 0, 0), mat=mat_dark)
    parts['ShinL'], parts['ShinR'] = shinL, shinR

    # Feet: a flat round pad standing upright (radius = footprint in local
    # XY, depth = vertical thickness) elongated forward via non-uniform
    # scale and yawed outward around Z for the splay. Built explicitly (not
    # via pair()) because a yaw rotation DOES need its sign flipped between
    # L/R to mirror correctly (unlike the pure-X pitch used everywhere else
    # in this rig). Depth/2 * scale.z sets the foot center height so its
    # underside sits exactly on Z=0 -- do not add any X/Y rotation here, it
    # would remap which local axis is "thickness" and dip the pad through
    # the ground plane.
    foot_depth = 0.045
    foot_scale = (1.3, 1.9, 1.0)
    foot_z = (foot_depth * foot_scale[2]) / 2.0
    foot_loc = (0.155, -0.01, foot_z)
    parts['FootL'] = add_cylinder('FootL', foot_loc, 0.085, foot_depth, segments=10,
                                   rot=(0, 0, math.radians(-24)),
                                   scale=foot_scale, mat=mat_light)
    parts['FootR'] = add_cylinder('FootR', (-foot_loc[0], foot_loc[1], foot_loc[2]), 0.085, foot_depth,
                                   segments=10, rot=(0, 0, math.radians(24)),
                                   scale=foot_scale, mat=mat_light)

    return parts


def report_tris(parts):
    total = 0
    for name, obj in parts.items():
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        n = len(bm.faces)
        bm.free()
        total += n
    print("ESTIMATED TOTAL TRIS (all parts, pre-join):", total)
    return total


# =============================================================================
# BATCH 2: vertex groups (with hip/shoulder/knee blending), join, armature
# =============================================================================

# part object name -> deform bone / vertex group it belongs to (rigid parts)
PART_TO_GROUP = {
    'Spine': 'Spine',
    'Head': 'Head', 'Muzzle': 'Head', 'EyeL': 'Head', 'EyeR': 'Head',
    'NoseTip': 'Nose',
    'EarShaftL': 'EarL', 'EarCapL': 'EarL', 'EarInnerL': 'EarL',
    'EarShaftR': 'EarR', 'EarCapR': 'EarR', 'EarInnerR': 'EarR',
    'Tail': 'Tail',
    'PawL': 'LegFL', 'PawR': 'LegFR',
    'FootL': 'ShinBL', 'FootR': 'ShinBR',
}

# parts that get a smooth weight gradient into a parent bone near a joint,
# instead of a single rigid vertex group. (own_obj_name: (own_group, parent_group))
BLEND_SPEC = {
    'ArmL': ('LegFL', 'Spine'), 'ArmR': ('LegFR', 'Spine'),
    'HaunchL': ('LegBL', 'Spine'), 'HaunchR': ('LegBR', 'Spine'),
    'ShinL': ('ShinBL', 'LegBL'), 'ShinR': ('ShinBR', 'LegBR'),
}

# bone_name: (head_xyz, tail_xyz, parent_bone_or_None)
# NOTE: every mirrored L/R pair below has head/tail X identical within the
# pair (only the overall X position differs between L and R) -- this keeps
# each bone's local axis direction free of any X component, which keeps
# x_axis == world +X for both bones (verified via the BONE_AXES print in
# build_armature). That guarantees identical pose rotation values on L/R
# produce a correctly mirrored result -- do not break this pattern.
BONE_DEFS = {
    'Spine':  ((0.0,   0.04, 0.22), (0.0,  -0.04, 0.38), None),
    'Head':   ((0.0,  -0.17, 0.40), (0.0,  -0.30, 0.42), 'Spine'),
    'Nose':   ((0.0,  -0.44, 0.405), (0.0,  -0.50, 0.405), 'Head'),
    # Head/tail follow the splayed ear axis so a pitch about the bone's local
    # X still swings the ear in its own plane.
    'EarL':   ((0.092, -0.16, 0.48), (0.196, -0.14, 0.95), 'Head'),
    'EarR':   ((-0.092, -0.16, 0.48), (-0.196, -0.14, 0.95), 'Head'),
    'Tail':   ((0.0,   0.15, 0.28), (0.0,   0.26, 0.30), 'Spine'),
    'LegFL':  ((0.095, -0.14, 0.22), (0.095, -0.14, 0.0), 'Spine'),
    'LegFR':  ((-0.095, -0.14, 0.22), (-0.095, -0.14, 0.0), 'Spine'),
    'LegBL':  ((0.145,  0.05, 0.30), (0.145,  0.09, 0.12), 'Spine'),
    'ShinBL': ((0.145,  0.09, 0.12), (0.145, -0.03, 0.0), 'LegBL'),
    'LegBR':  ((-0.145, 0.05, 0.30), (-0.145, 0.09, 0.12), 'Spine'),
    'ShinBR': ((-0.145, 0.09, 0.12), (-0.145, -0.03, 0.0), 'LegBR'),
}


def assign_rigid_group(obj, group_name):
    vg = obj.vertex_groups.get(group_name) or obj.vertex_groups.new(name=group_name)
    all_idx = list(range(len(obj.data.vertices)))
    vg.add(all_idx, 1.0, 'REPLACE')


def blend_weight_to_parent(obj, own_group_name, parent_group_name, start_frac=0.55, min_own=0.35):
    """Linear weight gradient along local Z: pure own_group below start_frac
    of the object's local height, blending toward parent_group above it."""
    verts = obj.data.vertices
    zs = [v.co.z for v in verts]
    zmin, zmax = min(zs), max(zs)
    height = (zmax - zmin) or 1.0
    own_vg = obj.vertex_groups.get(own_group_name) or obj.vertex_groups.new(name=own_group_name)
    parent_vg = obj.vertex_groups.get(parent_group_name) or obj.vertex_groups.new(name=parent_group_name)
    for v in verts:
        t = (v.co.z - zmin) / height
        if t <= start_frac:
            own_w, parent_w = 1.0, 0.0
        else:
            f = (t - start_frac) / (1 - start_frac)
            own_w = 1.0 - f * (1.0 - min_own)
            parent_w = 1.0 - own_w
        own_vg.add([v.index], own_w, 'REPLACE')
        if parent_w > 0.0001:
            parent_vg.add([v.index], parent_w, 'REPLACE')


def assign_vertex_groups(parts):
    for obj_name, group_name in PART_TO_GROUP.items():
        assign_rigid_group(parts[obj_name], group_name)
    for obj_name, (own_group, parent_group) in BLEND_SPEC.items():
        blend_weight_to_parent(parts[obj_name], own_group, parent_group)


def join_parts(parts):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in parts.values():
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts['Spine']
    bpy.ops.object.join()
    mesh_obj = bpy.context.view_layer.objects.active
    mesh_obj.name = 'RabbitMesh'
    mesh_obj.data.name = 'RabbitMesh'
    return mesh_obj


def clean_mesh(mesh_obj, merge_dist=0.0003):
    """Merge any exactly-coincident/duplicate vertices and recompute
    consistent outward-facing normals. Needed for a clean inverted-hull
    outline in the game (continuous normals, no stray internal faces)."""
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=merge_dist)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    after = len(bm.verts)
    bm.to_mesh(mesh_obj.data)
    bm.free()
    mesh_obj.data.update()
    print(f"CLEAN_MESH: verts {before} -> {after} (merged {before - after}), normals recalculated")


def build_armature():
    bpy.ops.object.add(type='ARMATURE', location=(0, 0, 0), enter_editmode=True)
    arm_obj = bpy.context.active_object
    arm_obj.name = 'RabbitArmature'
    arm = arm_obj.data
    arm.name = 'RabbitArmatureData'

    edit_bones = arm.edit_bones
    for b in list(edit_bones):
        edit_bones.remove(b)

    created = {}
    for bname, (head, tail, parent) in BONE_DEFS.items():
        eb = edit_bones.new(bname)
        eb.head = head
        eb.tail = tail
        eb.use_deform = True
        created[bname] = eb
    for bname, (head, tail, parent) in BONE_DEFS.items():
        if parent:
            created[bname].parent = created[parent]
            created[bname].use_connect = False

    # Diagnostic: print each bone's world-space axes so pose rotations below
    # can be reasoned about instead of guessed.
    for bname, eb in created.items():
        print(f"BONE_AXES {bname}: x={tuple(round(c,3) for c in eb.x_axis)} "
              f"y={tuple(round(c,3) for c in eb.y_axis)} z={tuple(round(c,3) for c in eb.z_axis)}")

    bpy.ops.object.mode_set(mode='OBJECT')
    return arm_obj


def skin_mesh_to_armature(mesh_obj, arm_obj):
    for bname in BONE_DEFS.keys():
        if bname not in mesh_obj.vertex_groups:
            mesh_obj.vertex_groups.new(name=bname)

    mod = mesh_obj.modifiers.new(name='Armature', type='ARMATURE')
    mod.object = arm_obj

    mesh_obj.parent = arm_obj
    mesh_obj.matrix_parent_inverse = arm_obj.matrix_world.inverted()


# =============================================================================
# BATCH 3: animations (Idle / Charge / Hop)
# =============================================================================
ALL_BONE_NAMES = list(BONE_DEFS.keys())


def setup_pose_bone_modes(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'XYZ'


def reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def apply_pose_and_key(arm_obj, frame, pose_dict):
    """pose_dict: {bone_name: (loc_or_None, rot_or_None, scale_or_None)}"""
    for bname, (loc, rot, scale) in pose_dict.items():
        pb = arm_obj.pose.bones[bname]
        if loc is not None:
            pb.location = loc
            pb.keyframe_insert(data_path="location", frame=frame)
        if rot is not None:
            pb.rotation_euler = rot
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        if scale is not None:
            pb.scale = scale
            pb.keyframe_insert(data_path="scale", frame=frame)


IDENTITY = ((0, 0, 0), (0, 0, 0), (1, 1, 1))


def base_pose(overrides=None):
    pose = {b: IDENTITY for b in ALL_BONE_NAMES}
    if overrides:
        pose.update(overrides)
    return pose


# NOTE: mirrored bone pairs (EarL/EarR, LegFL/LegFR, LegBL/LegBR, ShinBL/ShinBR)
# always get IDENTICAL rotation/scale values here (never sign-flipped) because
# each pair's bones were authored with head/tail deltas that only differ in
# X -- same local axis direction for both, confirmed by the BONE_AXES print
# in build_armature(). Applying identical local rotations to a mirrored rest
# pose produces a correctly mirrored world-space result.
CROUCH_OVERRIDES = {
    'Spine':   ((0, 0, -0.08), (0.16, 0, 0), (1.06, 1.06, 0.76)),
    'Head':    (None, (0.18, 0, 0), None),
    'Tail':    (None, (-0.14, 0, 0), None),
    # -0.48 rad (~27 deg) laid the ears so far back they vanished against the
    # body. Longer ears need less sweep to still read as relaxed.
    'EarL':    (None, (-0.30, 0, 0), None),
    'EarR':    (None, (-0.30, 0, 0), None),
    'LegFL':   (None, (0.18, 0, 0), (1, 1, 0.76)),
    'LegFR':   (None, (0.18, 0, 0), (1, 1, 0.76)),
    'LegBL':   (None, (0.44, 0, 0), (1, 1, 0.80)),
    'ShinBL':  (None, (-0.68, 0, 0), (1, 1, 0.68)),
    'LegBR':   (None, (0.44, 0, 0), (1, 1, 0.80)),
    'ShinBR':  (None, (-0.68, 0, 0), (1, 1, 0.68)),
}


def strip_location(overrides):
    """Return a copy with every bone's location replaced by None (no keyframe),
    keeping rotation/scale. Used in Hop so the root (Spine) never carries
    baked vertical displacement -- the game code owns the jump arc."""
    out = {}
    for bname, (loc, rot, scale) in overrides.items():
        out[bname] = (None, rot, scale)
    return out


def build_action_idle(arm_obj, fps):
    reset_pose(arm_obj)
    action = bpy.data.actions.new("Idle")
    action.use_fake_user = True
    arm_obj.animation_data.action = action

    length = int(round(2.0 * fps))
    f0, f1, f2, f3, f4 = 1, int(length * 0.25) + 1, int(length * 0.5) + 1, int(length * 0.75) + 1, length + 1

    apply_pose_and_key(arm_obj, f0, base_pose())

    peak_a = base_pose({
        'Spine': (None, None, (1, 1, 1.025)),
        'EarL':  (None, (0.07, 0, 0), None),
        'EarR':  (None, (0.07, 0, 0), None),
        'Nose':  (None, (0.18, 0, 0), None),
    })
    apply_pose_and_key(arm_obj, f1, peak_a)

    apply_pose_and_key(arm_obj, f2, base_pose())

    peak_b = base_pose({
        'Spine': (None, None, (1, 1, 0.985)),
        'EarL':  (None, (-0.04, 0, 0), None),
        'EarR':  (None, (-0.04, 0, 0), None),
        'Nose':  (None, (-0.06, 0, 0), None),
    })
    apply_pose_and_key(arm_obj, f3, peak_b)

    apply_pose_and_key(arm_obj, f4, base_pose())  # == f0, seamless loop

    action.frame_range = (f0, f4)
    return action, (f0, f4)


def build_action_charge(arm_obj, fps):
    reset_pose(arm_obj)
    action = bpy.data.actions.new("Charge")
    action.use_fake_user = True
    arm_obj.animation_data.action = action

    f0 = 1
    f1 = int(round(0.42 * fps)) + 1
    f2 = int(round(0.85 * fps)) + 1

    apply_pose_and_key(arm_obj, f0, base_pose())

    overshoot = dict(CROUCH_OVERRIDES)
    overshoot['Spine'] = ((0, 0, -0.085), (0.15, 0, 0), (1.07, 1.07, 0.76))
    overshoot['LegBL'] = (None, (0.40, 0, 0), (1, 1, 0.78))
    overshoot['LegBR'] = (None, (0.40, 0, 0), (1, 1, 0.78))
    overshoot['ShinBL'] = (None, (-0.62, 0, 0), (1, 1, 0.68))
    overshoot['ShinBR'] = (None, (-0.62, 0, 0), (1, 1, 0.68))
    apply_pose_and_key(arm_obj, f1, base_pose(overshoot))

    apply_pose_and_key(arm_obj, f2, base_pose(CROUCH_OVERRIDES))

    action.frame_range = (f0, f2)
    return action, (f0, f2)


def build_action_hop(arm_obj, fps):
    reset_pose(arm_obj)
    action = bpy.data.actions.new("Hop")
    action.use_fake_user = True
    arm_obj.animation_data.action = action

    f0 = 1
    f1 = int(round(0.22 * fps)) + 1
    f2 = int(round(0.55 * fps)) + 1
    f3 = int(round(0.88 * fps)) + 1
    f4 = int(round(1.25 * fps)) + 1

    # Start = Charge's held crouch, but with NO root (Spine) translation:
    # the game owns all vertical motion, this clip only changes the pose.
    apply_pose_and_key(arm_obj, f0, base_pose(strip_location(CROUCH_OVERRIDES)))

    pushoff = base_pose({
        'Spine':  (None, (-0.07, 0, 0), (0.92, 0.92, 1.20)),
        'Head':   (None, (-0.05, 0, 0), None),
        'Tail':   (None, (0.15, 0, 0), None),
        'EarL':   (None, (0.22, 0, 0), None),
        'EarR':   (None, (0.22, 0, 0), None),
        'LegFL':  (None, (-0.20, 0, 0), (1, 1, 1.12)),
        'LegFR':  (None, (-0.20, 0, 0), (1, 1, 1.12)),
        'LegBL':  (None, (-0.30, 0, 0), (1, 1, 1.15)),
        'LegBR':  (None, (-0.30, 0, 0), (1, 1, 1.15)),
        'ShinBL': (None, (0.35, 0, 0), (1, 1, 1.10)),
        'ShinBR': (None, (0.35, 0, 0), (1, 1, 1.10)),
    })
    apply_pose_and_key(arm_obj, f1, pushoff)

    apex = base_pose({
        'Spine':  (None, (0.05, 0, 0), (1.0, 1.0, 1.05)),
        'Head':   (None, (0.08, 0, 0), None),
        'Tail':   (None, (-0.10, 0, 0), None),
        'EarL':   (None, (-0.30, 0, 0), None),
        'EarR':   (None, (-0.30, 0, 0), None),
        'LegFL':  (None, (0.30, 0, 0), (1, 1, 0.85)),
        'LegFR':  (None, (0.30, 0, 0), (1, 1, 0.85)),
        'LegBL':  (None, (0.30, 0, 0), (1, 1, 0.85)),
        'LegBR':  (None, (0.30, 0, 0), (1, 1, 0.85)),
        'ShinBL': (None, (-0.45, 0, 0), (1, 1, 0.80)),
        'ShinBR': (None, (-0.45, 0, 0), (1, 1, 0.80)),
    })
    apply_pose_and_key(arm_obj, f2, apex)

    landing = base_pose({
        'Spine':  (None, (0.14, 0, 0), (1.10, 1.10, 0.78)),
        'Head':   (None, (0.12, 0, 0), None),
        'Tail':   (None, (-0.05, 0, 0), None),
        'EarL':   (None, (0.30, 0, 0), None),
        'EarR':   (None, (0.30, 0, 0), None),
        'LegFL':  (None, (0.12, 0, 0), (1, 1, 0.80)),
        'LegFR':  (None, (0.12, 0, 0), (1, 1, 0.80)),
        'LegBL':  (None, (0.35, 0, 0), (1, 1, 0.55)),
        'LegBR':  (None, (0.35, 0, 0), (1, 1, 0.55)),
        'ShinBL': (None, (-0.55, 0, 0), (1, 1, 0.70)),
        'ShinBR': (None, (-0.55, 0, 0), (1, 1, 0.70)),
    })
    apply_pose_and_key(arm_obj, f3, landing)

    # Settle to neutral standing. Spine stays unkeyed for location the whole
    # clip (see loc=None everywhere above) so there is zero baked root motion.
    # NOTE: base_pose() alone would key Spine's location at (0,0,0) here too
    # (IDENTITY sets loc=(0,0,0), not None) -- strip it so the Hop action
    # never creates a translation fcurve for Spine at all.
    final_pose = strip_location(base_pose())
    apply_pose_and_key(arm_obj, f4, final_pose)

    action.frame_range = (f0, f4)
    return action, (f0, f4)


def push_to_nla(arm_obj, action, frame_range, track_name):
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = track_name
    start, end = frame_range
    track.strips.new(action.name, int(start), action)


def build_animations(arm_obj):
    fps = 24
    bpy.context.scene.render.fps = fps
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    setup_pose_bone_modes(arm_obj)

    idle_action, idle_range = build_action_idle(arm_obj, fps)
    push_to_nla(arm_obj, idle_action, idle_range, "Idle")

    charge_action, charge_range = build_action_charge(arm_obj, fps)
    push_to_nla(arm_obj, charge_action, charge_range, "Charge")

    hop_action, hop_range = build_action_hop(arm_obj, fps)
    push_to_nla(arm_obj, hop_action, hop_range, "Hop")

    arm_obj.animation_data.action = None
    reset_pose(arm_obj)

    info = {'Idle': (idle_range, fps), 'Charge': (charge_range, fps), 'Hop': (hop_range, fps)}
    for name, ((s, e), fps_) in info.items():
        frames = e - s
        print(f"ACTION {name}: frames {s}-{e} ({frames} frames, {frames / fps_:.2f}s @ {fps_}fps)")
    return info


# =============================================================================
# BATCH 4: export to GLB
# =============================================================================
def export_glb(filepath):
    try:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    except Exception:
        pass
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=False,
        export_yup=True,
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_apply=False,
        export_materials='EXPORT',
        export_cameras=False,
        export_lights=False,
    )


if __name__ == "__main__":
    clear_scene()
    parts = build_body_parts()
    report_tris(parts)
    print("FORWARD CONVENTION:", FORWARD_NOTE)

    assign_vertex_groups(parts)
    mesh_obj = join_parts(parts)
    clean_mesh(mesh_obj)
    arm_obj = build_armature()
    skin_mesh_to_armature(mesh_obj, arm_obj)

    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    print("FINAL MESH TRIS:", len(bm.faces))
    bm.free()
    print("VERTEX GROUPS:", [vg.name for vg in mesh_obj.vertex_groups])
    print("BONES:", [b.name for b in arm_obj.data.bones])

    build_animations(arm_obj)

    bpy.ops.wm.save_as_mainfile(filepath=r"C:\Users\user\bunny-race\blender\rabbit_wip.blend")

    out_path = r"C:\Users\user\bunny-race\assets\rabbit.glb"
    export_glb(out_path)

    import os
    size = os.path.getsize(out_path)
    print(f"EXPORTED {out_path} ({size} bytes, {size/1024:.1f} KB)")
    print("BATCH4 OK")
