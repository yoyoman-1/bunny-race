// Small one-shot visual flourishes layered on top of the core game feel -
// purely cosmetic, no gameplay reads/writes. Currently: an expanding ground
// ring that flashes at the player's feet on a successful Perfect Hop.
import * as THREE from 'three';

const POOL_SIZE = 3;
const RING_LIFE = 0.42;

export function createImpactFX(scene) {
  const pool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const geo = new THREE.RingGeometry(0.4, 0.62, 28);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe28a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
    pool.push({ mesh, life: RING_LIFE + 1 });
  }
  let cursor = 0;

  function trigger(position) {
    const r = pool[cursor];
    cursor = (cursor + 1) % POOL_SIZE;
    r.life = 0;
    r.mesh.position.set(position.x, 0.06, position.z);
    r.mesh.scale.setScalar(1);
    r.mesh.visible = true;
    r.mesh.material.opacity = 0.85;
  }

  function update(dt) {
    for (const r of pool) {
      if (!r.mesh.visible) continue;
      r.life += dt;
      const t = r.life / RING_LIFE;
      if (t >= 1) { r.mesh.visible = false; continue; }
      r.mesh.scale.setScalar(1 + t * 3.2);
      r.mesh.material.opacity = 0.85 * (1 - t);
    }
  }

  return { trigger, update };
}

// Timing cue: a classic rhythm-game shrinking ring drawn on the ground under
// the rabbit. A fixed "target" ring marks the Perfect Hop moment; an
// "incoming" ring shrinks onto it as touchdown approaches, so the player can
// see the beat coming instead of inferring it from the hop animation. The
// target ring flips to green for the duration of the grace window.
// Sized from screenshots, not from taste: at 0.95 the target ring was ~30px
// on a 1280-wide frame and simply went unnoticed during play, which made the
// Perfect window feel like guesswork.
const TARGET_R = 1.9;
const INCOMING_R = 5.6;

export function createTimingCue(scene) {
  function ring(inner, outer, color, order) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 40),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0, side: THREE.DoubleSide,
        depthWrite: false, depthTest: false, toneMapped: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  }
  // Unit-radius geometry, scaled per frame, so one mesh covers every radius.
  const target = ring(0.86, 1.0, 0xffffff, 6);
  const incoming = ring(0.9, 1.0, 0x6fe3ff, 7);

  /**
   * @param {THREE.Vector3} pos  rabbit world position
   * @param {number} approach    0..1 progress toward touchdown
   * @param {boolean} graceOpen  true while the Perfect window is open
   * @param {boolean} airborne   false when grounded (hides the cue)
   */
  function update(pos, approach, graceOpen, airborne) {
    const show = airborne || graceOpen;
    target.visible = show;
    incoming.visible = show;
    if (!show) return;

    target.position.set(pos.x, 0.05, pos.z);
    incoming.position.set(pos.x, 0.05, pos.z);
    if (graceOpen) {
      // The window is open: flare the target ring green and wide so "press
      // now" is unmistakable even in peripheral vision.
      target.scale.setScalar(TARGET_R * 1.35);
      target.material.color.setHex(0x4dff7a);
      target.material.opacity = 1;
      incoming.scale.setScalar(TARGET_R * 1.35);
      incoming.material.color.setHex(0x4dff7a);
      incoming.material.opacity = 0.9;
      return;
    }
    target.scale.setScalar(TARGET_R);
    target.material.color.setHex(0xffffff);
    target.material.opacity = 0.55;

    const r = INCOMING_R + (TARGET_R - INCOMING_R) * approach;
    incoming.scale.setScalar(r);
    incoming.material.color.setHex(0x6fe3ff);
    // Fade in late so the ring reads as "the beat is arriving".
    incoming.material.opacity = 0.3 + 0.65 * approach;
  }

  return { update };
}

/**
 * Marker on the ground where the current hop will land. Green on the track,
 * red once the predicted spot is out on the grass, so a steer that is about
 * to cost speed is visible before it happens rather than after.
 */
export function createLandingMarker(scene) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.2, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide,
      depthWrite: false, depthTest: false, toneMapped: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 6;
  scene.add(ring);

  // A cross inside the ring: at a distance the ring alone is a few pixels of
  // thin outline and reads as noise rather than as a target.
  const cross = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.16),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0,
      depthWrite: false, depthTest: false, toneMapped: false,
    })
  );
  cross.rotation.x = -Math.PI / 2;
  cross.renderOrder = 6;
  scene.add(cross);

  function update(pos, onTrack, visible) {
    ring.visible = cross.visible = visible;
    if (!visible) return;
    ring.position.set(pos.x, 0.07, pos.z);
    cross.position.set(pos.x, 0.07, pos.z);
    const col = onTrack ? 0xffffff : 0xff5a4a;
    ring.material.color.setHex(col);
    cross.material.color.setHex(col);
    ring.material.opacity = onTrack ? 0.5 : 0.9;
    cross.material.opacity = onTrack ? 0.35 : 0.8;
    const s = onTrack ? 1 : 1.25;
    ring.scale.setScalar(s);
    cross.scale.setScalar(s);
  }

  return { update };
}

/**
 * Streaks that rush past the camera, scaled by hop tier. Pure speed feel:
 * at tier 3 the rabbit moves 3.5x its tier-0 speed but, with nothing close
 * to the camera, almost nothing on screen said so.
 */
export function createSpeedStreaks(scene) {
  const COUNT = 60;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(COUNT * 2 * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
    depthTest: false, toneMapped: false, fog: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 20;
  scene.add(lines);

  // Each streak lives in camera space: an angle round the view axis, a radius
  // out from it and a depth that sweeps toward the camera and recycles.
  // Radius is stored as a FRACTION of the view half-height at the streak's
  // own depth, not as a world distance. A fixed world radius put streaks
  // across the middle of the screen when they were far away, which read as
  // scratches on the lens rather than as speed - real radial blur is empty
  // in the centre and only builds toward the edges.
  const R_MIN = 0.42; // keep the centre of the screen completely clear
  const R_MAX = 1.15; // out past the corners
  const seeds = [];
  for (let i = 0; i < COUNT; i++) {
    seeds.push({
      a: Math.random() * Math.PI * 2,
      rf: R_MIN + Math.random() * (R_MAX - R_MIN),
      z: -(3 + Math.random() * 24),
      speed: 0.8 + Math.random() * 0.6,
    });
  }

  const _v = new THREE.Vector3();
  function update(dt, camera, tier) {
    const intensity = Math.max(0, (tier - 1.1) / 1.9); // only tiers 2 and 3
    mat.opacity = intensity * 0.26;
    lines.visible = intensity > 0.01;
    if (!lines.visible) return;
    const rush = 36 + tier * 26;
    const halfH = Math.tan((camera.fov * Math.PI) / 360);
    for (let i = 0; i < COUNT; i++) {
      const s = seeds[i];
      s.z += rush * s.speed * dt;
      if (s.z > -2.5) {
        s.z = -(18 + Math.random() * 10);
        s.a = Math.random() * Math.PI * 2;
        s.rf = R_MIN + Math.random() * (R_MAX - R_MIN);
      }
      const len = 1.0 + tier * 0.9;
      // Constant screen radius: world radius has to grow with depth.
      const r = s.rf * halfH * -s.z;
      const x = Math.cos(s.a) * r;
      const y = Math.sin(s.a) * r;
      _v.set(x, y, s.z).applyMatrix4(camera.matrixWorld);
      pos[i * 6] = _v.x; pos[i * 6 + 1] = _v.y; pos[i * 6 + 2] = _v.z;
      const zb = s.z - len;
      const rb = s.rf * halfH * -zb;
      _v.set(Math.cos(s.a) * rb, Math.sin(s.a) * rb, zb).applyMatrix4(camera.matrixWorld);
      pos[i * 6 + 3] = _v.x; pos[i * 6 + 4] = _v.y; pos[i * 6 + 5] = _v.z;
    }
    geo.attributes.position.needsUpdate = true;
  }

  return { update };
}
