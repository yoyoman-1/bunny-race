// AI opponents. Reuse the same (progress, lateral) track coordinate system
// as player.js so standings/rendering code can treat every racer uniformly,
// but drive the state machine with simple timers + dice rolls instead of
// the player's press/release input - per DESIGN.md this doesn't need to be
// as nuanced as the player's hand-feel, just rhythmic rather than a
// constant glide, with a per-AI Perfect Hop success rate for difficulty.
import * as THREE from 'three';
import { PHYSICS, speedForTier } from './player.js?v=25';
import { createAnimDriver } from './visual.js?v=25';
import { createTrail } from './trail.js?v=25';

const {
  BASE_SPEED, MAX_CHARGE_SPEED, CHARGE_MAX_MS, MAX_TIER,
  SPEED_CAP, STUMBLE_MS, GRASS_FACTOR,
} = PHYSICS;

const STEER_SPEED = 9;

export function createAI(scene, track, rabbitAsset, config, startLateral) {
  const group = rabbitAsset.root;
  scene.add(group);
  const anim = createAnimDriver(rabbitAsset);
  const trail = createTrail(scene);

  // Note: everyone starts at progress 0 (the start line) and is only
  // staggered sideways. Staggering AI *behind* the line via a negative
  // progress would wrap (via track.wrapProgress) to just-under-totalLength,
  // which the race.js ranking metric (lapCount*length + progress) reads as
  // "almost a full lap ahead" rather than "a few units behind" - a trap we
  // hit and had to back out of during testing.
  const s = {
    state: 'idle',
    progress: 0,
    prevProgress: 0,
    lateral: startLateral,
    targetLateral: startLateral,
    forwardSpeed: BASE_SPEED,
    tier: 0,
    bestTier: 0,
    lapCount: 0,
    idleTimer: 0,
    idleDelay: randRange(config.idleMin, config.idleMax),
    chargeTimer: 0,
    chargeTargetMs: 0,
    airTime: 0,
    airDuration: 0.5,
    hopHeight: 1.0,
    stumbleTimer: 0,
    weaveTimer: 0,
    onTrack: true,
    buffMul: 1,
    buffTimer: 0,
  };

  function randRange(a, b) { return a + Math.random() * (b - a); }

  function launch(speed, tier) {
    s.forwardSpeed = Math.min(speed, SPEED_CAP);
    s.tier = tier;
    if (tier > s.bestTier) s.bestTier = tier;
    s.hopHeight = 0.9 + tier * 0.18;
    s.airDuration = 0.42 + s.forwardSpeed / 32;
    s.airTime = 0;
    s.state = 'air';
  }

  // Same ladder the player climbs: a hit is +1 tier, a miss is -1 tier, and
  // speed is read straight off the tier. An AI's perfectChance therefore maps
  // to a predictable average tier (a bounded random walk), which is what makes
  // the three difficulty settings actually differ instead of all pinning at
  // the speed cap the way the old compounding model did.
  function land() {
    if (Math.random() < config.perfectChance) {
      s.tier = Math.min(s.tier + 1, MAX_TIER);
    } else {
      s.tier = Math.max(0, s.tier - 1);
    }
    launch(speedForTier(s.tier), s.tier);
  }

  function startCharge() {
    s.state = 'charging';
    s.chargeTimer = 0;
    s.chargeTargetMs = randRange(config.chargeMin, config.chargeMax) * CHARGE_MAX_MS;
  }

  const _pos = new THREE.Vector3();
  const _tan = new THREE.Vector3();

  function update(dt) {
    if (s.buffTimer > 0) {
      s.buffTimer -= dt * 1000;
      if (s.buffTimer <= 0) { s.buffTimer = 0; s.buffMul = 1; }
    }

    if (s.state === 'idle') {
      s.idleTimer += dt;
      if (s.idleTimer >= s.idleDelay) startCharge();
    } else if (s.state === 'charging') {
      s.chargeTimer += dt * 1000;
      if (s.chargeTimer >= s.chargeTargetMs) {
        const ratio = Math.min(s.chargeTargetMs / CHARGE_MAX_MS, 1);
        launch(BASE_SPEED + ratio * (MAX_CHARGE_SPEED - BASE_SPEED), 0);
      }
    } else if (s.state === 'air') {
      s.weaveTimer -= dt;
      if (s.weaveTimer <= 0) {
        s.weaveTimer = randRange(0.5, 1.1);
        // Aim for the inside of the upcoming bend, by skill. A weak AI mostly
        // wanders (as all of them used to); a strong one hugs the line. This
        // doubles as a second difficulty lever alongside perfectChance.
        const k = track.curvatureAt(s.progress + s.forwardSpeed * 0.6);
        const inside = Math.sign(k) * track.halfWidth * 0.72;
        const skill = config.lineSkill ?? config.perfectChance;
        const wander = randRange(-track.halfWidth * 0.55, track.halfWidth * 0.55);
        s.targetLateral = Math.abs(k) > 0.001
          ? inside * skill + wander * (1 - skill)
          : wander * 0.6;
      }
      const diff = s.targetLateral - s.lateral;
      s.lateral = track.clampLateral(s.lateral + Math.sign(diff) * Math.min(Math.abs(diff), STEER_SPEED * dt));
      s.onTrack = track.isOnTrack(s.lateral);
      const advanceRate = (s.onTrack ? 1 : GRASS_FACTOR) * s.buffMul
        * track.lineGain(s.progress, s.lateral);
      s.prevProgress = s.progress;
      s.progress = track.wrapProgress(s.progress + s.forwardSpeed * dt * advanceRate);
      if (s.progress < s.prevProgress - track.totalLength * 0.5) s.lapCount++;
      s.airTime += dt;
      if (s.airTime >= s.airDuration) {
        s.airTime = s.airDuration;
        land();
      }
    } else if (s.state === 'stumble') {
      s.stumbleTimer += dt;
      if (s.stumbleTimer * 1000 >= STUMBLE_MS) {
        s.state = 'idle';
        s.idleTimer = 0;
        s.idleDelay = randRange(config.idleMin, config.idleMax);
      }
    }

    track.getFrame(s.progress, s.lateral, _pos, _tan);
    let hopY = 0;
    if (s.state === 'air') {
      const t = s.airTime / s.airDuration;
      hopY = 4 * s.hopHeight * t * (1 - t);
    }
    group.position.set(_pos.x, _pos.y + hopY, _pos.z);
    const lookTarget = _pos.clone().add(_tan);
    group.up.set(0, 1, 0);
    group.lookAt(lookTarget.x, group.position.y, lookTarget.z);

    const animName = s.state === 'charging' ? 'Charge' : s.state === 'air' ? 'Hop' : 'Idle';
    anim.play(animName);
    anim.update(dt);
    trail.update(dt, group.position, s.tier);
  }

  return {
    group,
    update,
    isPlayer: false,
    name: config.name,
    applyBuff(multiplier, durationMs) {
      s.buffMul = multiplier;
      s.buffTimer = durationMs;
    },
    getRaceState() {
      return {
        progress: s.progress, lapCount: s.lapCount, tier: s.tier,
        bestTier: s.bestTier, lateral: s.lateral,
      };
    },
    nudgeLateral(d) {
      s.lateral = track.clampLateral(s.lateral + d);
      s.targetLateral = track.clampLateral(s.targetLateral + d * 0.5);
    },
  };
}

// Three difficulty tiers per DESIGN.md: rougher charge timing + lower
// Perfect Hop success at the easy end, tight/near-max charges and high
// chain reliability at the hard end.
export const AI_CONFIGS = [
  { name: 'Clover', perfectChance: 0.38, chargeMin: 0.35, chargeMax: 0.75, idleMin: 0.05, idleMax: 0.25 },
  { name: 'Pepper', perfectChance: 0.55, chargeMin: 0.55, chargeMax: 0.90, idleMin: 0.03, idleMax: 0.15 },
  { name: 'Thorn', perfectChance: 0.70, chargeMin: 0.75, chargeMax: 1.00, idleMin: 0.01, idleMax: 0.08 },
];
