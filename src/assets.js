// Asset loading layer.
// Tries to load real .glb art (assets/rabbit.glb, assets/props.glb). If the
// file is missing or fails to parse, falls back to a procedural stand-in
// built from built-in three.js geometry so the game is always playable.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { toonify } from './toon.js?v=25';
import { addOutline, getOutlineMaterial } from './outline.js?v=25';

const loader = new GLTFLoader();

// The rabbit art reads as "an ant on a huge track" at its native size next
// to our (intentionally wide, multi-racer) track - scale the character up
// so it reads as the focal point. Outline thickness is added in view-space
// *after* the model matrix (so it doesn't auto-grow with the mesh's own
// scale - see outline.js), so every rabbit-outline thickness below is
// pre-multiplied by this same factor to keep the rim weight proportional.
const RABBIT_SCALE = 2.3;

/**
 * Attempt to load a .glb. Resolves with {gltf, animations} on success,
 * or null if the file is missing/broken (never rejects).
 */
function tryLoadGLTF(url) {
  return new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => resolve(gltf),
      undefined,
      () => resolve(null) // 404 / parse error -> fallback path
    );
  });
}

/**
 * Builds a procedural rabbit: capsule body + two thin ear boxes + a tail.
 * Returns a THREE.Group with named sub-parts so the animation/charge code
 * can squash it without caring whether it's real art or not.
 */
function buildFallbackRabbit() {
  const group = new THREE.Group();
  group.name = 'rabbit-fallback';

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf5f0e6, roughness: 0.8 });
  const earMat = new THREE.MeshStandardMaterial({ color: 0xf2c9c9, roughness: 0.9 });

  const bodyGeo = new THREE.CapsuleGeometry(0.42, 0.5, 4, 8);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.rotation.x = Math.PI / 2;
  body.position.y = 0.62;
  body.castShadow = true;
  body.name = 'body';
  group.add(body);

  const earGeo = new THREE.BoxGeometry(0.12, 0.55, 0.06);
  const earL = new THREE.Mesh(earGeo, earMat);
  earL.position.set(-0.14, 1.25, 0.05);
  earL.rotation.z = 0.12;
  earL.name = 'earL';
  const earR = earL.clone();
  earR.position.x = 0.14;
  earR.rotation.z = -0.12;
  earR.name = 'earR';
  group.add(earL, earR);

  const tailGeo = new THREE.SphereGeometry(0.14, 8, 8);
  const tail = new THREE.Mesh(tailGeo, bodyMat);
  tail.position.set(0, 0.55, -0.42);
  tail.name = 'tail';
  group.add(tail);

  // Pivot used to apply the crouch/squash so legs stay visually grounded.
  const squashPivot = new THREE.Group();
  squashPivot.name = 'squashPivot';
  squashPivot.add(body, earL, earR, tail);
  group.add(squashPivot);

  group.userData.parts = { squashPivot, earL, earR };
  group.userData.hasRealAnimations = false;
  toonify(group);
  addOutline(group, getOutlineMaterial(0.0011 * RABBIT_SCALE, 0x181512));
  group.scale.setScalar(RABBIT_SCALE);
  return group;
}

// Cache the network fetch so every racer (player + N AI) shares one load,
// but each call below still gets its own cloned scene graph + mixer so
// animations/poses don't interfere between instances.
let rabbitGltfPromise = null;
function getRabbitGltf() {
  if (!rabbitGltfPromise) rabbitGltfPromise = tryLoadGLTF('../assets/rabbit.glb');
  return rabbitGltfPromise;
}

/**
 * Loads (or clones an already-loaded) rabbit. Returns
 * { root, mixer, actions, parts, isFallback }. `actions` is a map of
 * name -> AnimationAction when real art is present, otherwise an empty
 * object (fallback uses simple scale-based "animation"). Safe to call
 * multiple times (e.g. once per AI racer) - each call yields an
 * independently animatable instance.
 */
/**
 * Retints only the main fur material, leaving the belly/ear/eye materials
 * alone. Materials are cloned first: SkeletonUtils.clone shares material
 * instances across clones, so tinting in place would recolour every racer.
 */
function tintFur(root, hex) {
  if (!hex) return;
  const col = new THREE.Color(hex);
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const next = mats.map((m) => {
      if (!m) return m;
      // The fur material is the mid-brown one; the cream belly (very light)
      // and the pink inner ear (strongly red) must keep their own colours.
      const c = m.color;
      if (!c) return m;
      const isCream = c.r > 0.85 && c.g > 0.8 && c.b > 0.7;
      const isPink = c.r > 0.6 && c.g < 0.45 && c.b > 0.2 && c.b < 0.6;
      const isDark = c.r < 0.2 && c.g < 0.2 && c.b < 0.2;
      if (isCream || isPink || isDark) return m;
      const m2 = m.clone();
      m2.color = col.clone();
      return m2;
    });
    o.material = Array.isArray(o.material) ? next : next[0];
  });
}

export async function loadRabbit(options = {}) {
  const gltf = await getRabbitGltf();
  if (gltf && gltf.scene) {
    const root = cloneSkeleton(gltf.scene);
    root.name = 'rabbit-art';
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of gltf.animations || []) {
      actions[clip.name] = mixer.clipAction(clip);
    }
    toonify(root);
    tintFur(root, options.furColor);
    addOutline(root, getOutlineMaterial(0.001 * RABBIT_SCALE, 0x181512));
    root.scale.setScalar(RABBIT_SCALE);
    return { root, mixer, actions, isFallback: false };
  }
  const root = buildFallbackRabbit();
  return { root, mixer: null, actions: {}, isFallback: true };
}

/**
 * Loads shared track/prop art (track segments, carrot, mud puddle).
 * Returns null pieces when the .glb isn't ready; callers fall back to
 * procedural geometry built by track.js / items.js themselves.
 */
export async function loadProps() {
  const gltf = await tryLoadGLTF('../assets/props.glb');
  if (gltf && gltf.scene) {
    toonify(gltf.scene, { receiveShadow: true });
    return { scene: gltf.scene, isFallback: false };
  }
  return { scene: null, isFallback: true };
}
