// Track-side dressing: fence posts along both edges, mushrooms scattered on
// the grass, and a finish arch at the start/finish line. Pure set-dressing -
// reads track.getFrame()/halfWidth only, never touches gameplay state. Uses
// the named nodes in props.glb when available (already toon-shaded once by
// assets.js's loadProps()); falls back to small procedural stand-ins so the
// scene still reads as "a track" with no art loaded at all.
import * as THREE from 'three';
import { toonify } from './toon.js?v=23';
import { addOutline, getOutlineMaterial } from './outline.js?v=23';

const FENCE_SPACING = 22; // arc-length units between posts, per side
const FENCE_EDGE_GAP = 0.9;
const MUSHROOM_COUNT = 14;
const UP = new THREE.Vector3(0, 1, 0);

function findNode(root, name) {
  let found = null;
  root.traverse((o) => { if (!found && o.name === name) found = o; });
  return found;
}
function cloneNode(root, name) {
  const n = findNode(root, name);
  if (!n) return null;
  const c = n.clone(true);
  c.position.set(0, 0, 0);
  c.rotation.set(0, 0, 0);
  c.scale.set(1, 1, 1);
  return c;
}

/** Orients `obj` so its local axes map to the given world basis vectors. */
function setBasis(obj, xAxis, yAxis, zAxis) {
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  obj.quaternion.setFromRotationMatrix(m);
}

// --- fallback stand-ins (used only when props.glb / the named node is missing) ---
function buildFallbackFence() {
  const group = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xe0b060 });
  const postGeo = new THREE.BoxGeometry(0.14, 0.85, 0.14);
  for (const x of [-0.9, 0.9]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(x, 0.42, 0);
    group.add(post);
  }
  const railGeo = new THREE.BoxGeometry(1.9, 0.1, 0.08);
  for (const y of [0.3, 0.58]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(0, y, 0);
    group.add(rail);
  }
  toonify(group, { castShadow: true });
  return group;
}

function buildFallbackMushroom() {
  const group = new THREE.Group();
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 0.42, 8),
    new THREE.MeshStandardMaterial({ color: 0xf4e9c9 })
  );
  stem.position.y = 0.21;
  group.add(stem);
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xc23b3b })
  );
  cap.position.y = 0.42;
  group.add(cap);
  toonify(group, { castShadow: true });
  return group;
}

function buildFallbackArch() {
  const group = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8 });
  const barMat = new THREE.MeshStandardMaterial({ color: 0xd43b3b });
  const postGeo = new THREE.CylinderGeometry(0.18, 0.18, 4.2, 8);
  for (const x of [-4.8, 4.8]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(x, 2.1, 0);
    group.add(post);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(9.9, 0.5, 0.4), barMat);
  bar.position.set(0, 4.1, 0);
  group.add(bar);
  toonify(group, { castShadow: true });
  return group;
}

/** Cheap deterministic pseudo-random in [0,1), seeded by an integer index. */
function hash(i) {
  const x = Math.sin(i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function decorateTrack(scene, track, propsAsset) {
  const propsScene = propsAsset && !propsAsset.isFallback ? propsAsset.scene : null;
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();

  // --- fence, dashed along both edges ---
  for (let p = 0; p < track.totalLength; p += FENCE_SPACING) {
    for (const sign of [1, -1]) {
      const fence = (propsScene && cloneNode(propsScene, 'Prop_Fence')) || buildFallbackFence();
      track.getFrame(p, sign * (track.halfWidth + FENCE_EDGE_GAP), pos, tan);
      const side = new THREE.Vector3().crossVectors(UP, tan).normalize();
      setBasis(fence, tan, UP, side);
      fence.position.copy(pos);
      scene.add(fence);
    }
  }

  // --- mushrooms scattered just past the grass line ---
  for (let i = 0; i < MUSHROOM_COUNT; i++) {
    const frac = (i + hash(i * 3 + 1) * 0.6) / MUSHROOM_COUNT;
    const sign = hash(i * 7 + 2) > 0.5 ? 1 : -1;
    const dist = track.halfWidth + 2 + hash(i * 5 + 3) * 6;
    const mushroom = (propsScene && cloneNode(propsScene, 'Prop_Mushroom')) || buildFallbackMushroom();
    track.getFrame(frac * track.totalLength, sign * dist, pos, tan);
    mushroom.position.copy(pos);
    mushroom.rotation.y = hash(i * 11 + 4) * Math.PI * 2;
    const scale = 0.8 + hash(i * 13 + 5) * 0.6;
    mushroom.scale.setScalar(scale);
    scene.add(mushroom);
  }

  // --- finish arch spanning the track at the start/finish line (progress 0) ---
  // Orienting strictly to the tangent at the exact point progress=0 is
  // "correct" in isolation, but this track's start/finish sits right at the
  // pinch point of an S-curve (tangent swings ~40 degrees over the ~20
  // units on either side of it - see the control points in createTrack).
  // A camera following the player a few units before the line is already
  // looking along a noticeably different tangent, so an arch square to the
  // literal progress=0 tangent reads as skewed on approach, which is the
  // common-case view of it. Bias the arch's rotation toward the tangent a
  // bit further back on the approach side instead, so it reads as square
  // from where it's actually seen, at a small cost to being slightly
  // off-square exactly at the instant of crossing.
  const arch = (propsScene && cloneNode(propsScene, 'Prop_FinishArch')) || buildFallbackArch();
  track.getFrame(0, 0, pos, tan); // placement stays exactly on the line
  const approachPos = new THREE.Vector3();
  track.getFrame(track.wrapProgress(-9), 0, approachPos, tan); // overwrite `tan` with the approach-side tangent
  const archSide = new THREE.Vector3().crossVectors(UP, tan).normalize();
  setBasis(arch, archSide, UP, tan);
  arch.position.copy(pos);
  arch.scale.setScalar(1.18);
  scene.add(arch);
  addOutline(arch, getOutlineMaterial(0.001, 0x181512));
}
