// Core "charge-hop" movement model.
//
// States: idle -> charging -> air -> grace -> (idle | stumble) -> idle
//   idle     grounded, accepting a new charge press
//   charging button held, power ring filling, rabbit crouches
//   air      airborne, following a parabolic hop arc, player can steer
//   grace    just landed; a press within PERFECT_WINDOW_MS chains a
//            Perfect Hop (keeps + boosts speed); otherwise it times out
//            into a stumble (speed resets to base, brief control lock)
//   stumble  short recovery lock-out after a missed landing
import * as THREE from 'three';
import { createAnimDriver } from './visual.js?v=26';
import { createTrail } from './trail.js?v=26';
import * as sfx from './audio.js?v=26';

const BASE_SPEED = 6;        // units/sec at tier 0
const MAX_CHARGE_SPEED = 14; // units/sec at full charge release (race start)
const CHARGE_MAX_MS = 800;
const PERFECT_WINDOW_MS = 200;
const TIER_STEP = 5;         // speed added per tier: 6 / 11 / 16 / 21
const MAX_TIER = 3;
const SPEED_CAP = 26;
const STUMBLE_MS = 220;
const GRASS_FACTOR = 0.72;   // progress-advance penalty while off-track
const EARLY_DIP = 0.9;       // extra speed cut for pressing mid-air (mashing)
const GRACE_ROLL = 0.85;     // travel rate while the Perfect window is open

/** Cruising speed for a tier. */
export function speedForTier(tier) {
  return Math.min(BASE_SPEED + tier * TIER_STEP, SPEED_CAP);
}
const STEER_SPEED = 11;      // lateral units/sec at full steer input while airborne
// Steering was inverted: pressing right sent the rabbit left.
//
// track.js builds its side vector as `up x tangent`, which for a Y-up
// right-handed system points to the traveller's LEFT - its own code names
// `p + side*HALF_WIDTH` "left". So +lateral is track-left, while the input
// layer reports +steerAxis for screen-right. The two conventions are
// opposites, and nothing converted between them.
//
// Fixed here, at the single point where input becomes movement, rather than
// by flipping the sign of `lateral` itself: that convention is baked into
// curvature/lineGain, AI line targeting, item placements and the starting
// grid stagger, and changing it would silently invert all of them too.
const STEER_TO_LATERAL = -1;
const CROUCH_SCALE_Y = 0.55;
const CROUCH_SCALE_XZ = 1.18;

// Shared physics constants re-exported so ai.js can match the player's
// sense of speed/scale instead of drifting out of sync over time.
export const PHYSICS = {
  BASE_SPEED, MAX_CHARGE_SPEED, CHARGE_MAX_MS, TIER_STEP, MAX_TIER,
  SPEED_CAP, STUMBLE_MS, GRASS_FACTOR, EARLY_DIP,
};

export function createPlayer(scene, track, input, rabbitAsset) {
  const group = rabbitAsset.root;
  scene.add(group);
  const anim = createAnimDriver(rabbitAsset);
  const trail = createTrail(scene);

  const parts = group.userData.parts; // present on fallback rabbit only
  const squashPivot = parts ? parts.squashPivot : null;

  const s = {
    state: 'idle',
    progress: 0,
    lateral: 0,
    forwardSpeed: 0,      // current cruising speed used by the next launch
    tier: 0,
    chargeStart: 0,
    chargeRatio: 0,
    airTime: 0,
    airDuration: 0.5,
    hopHeight: 1.0,
    graceTimer: 0,
    stumbleTimer: 0,
    onTrack: true,
    lastHopWasPerfect: false,
    earlyPress: false,
    lapCount: 0,
    bestTier: 0,
    prevProgress: 0,
    buffMul: 1,
    buffTimer: 0,
    lineGain: 1,
  };

  function launch(speed, tier) {
    s.forwardSpeed = Math.min(speed, SPEED_CAP);
    s.tier = tier;
    if (tier > s.bestTier) s.bestTier = tier;
    s.hopHeight = 0.9 + tier * 0.18;
    s.airDuration = 0.42 + s.forwardSpeed / 32;
    s.airTime = 0;
    s.earlyPress = false;
    s.state = 'air';
  }

  input.onPress(() => {
    const now = performance.now();
    if (s.state === 'idle') {
      s.state = 'charging';
      s.chargeStart = now;
      s.chargeRatio = 0;
      sfx.chargeStart();
    } else if (s.state === 'grace') {
      // Perfect Hop: chain speed upward instead of resetting.
      s.lastHopWasPerfect = true;
      s.earlyPress = false;
      s.tier = Math.min(s.tier + 1, MAX_TIER);
      sfx.sfxPerfect(s.tier);
      launch(speedForTier(s.tier), s.tier);
    } else if (s.state === 'air' && !s.earlyPress) {
      // Pressed too early. Cost a little speed and the combo so that
      // mashing is strictly worse than timing the landing - but never
      // stop the rabbit. Flagged so one hop is only punished once.
      s.earlyPress = true;
      s.tier = Math.max(0, s.tier - 1);
      s.forwardSpeed = Math.max(BASE_SPEED, s.forwardSpeed * EARLY_DIP);
      sfx.sfxEarly();
    }
    // charging / stumble: extra presses are ignored.
  });

  input.onRelease(() => {
    if (s.state !== 'charging') return;
    const ratio = s.chargeRatio;
    const speed = BASE_SPEED + ratio * (MAX_CHARGE_SPEED - BASE_SPEED);
    s.lastHopWasPerfect = false;
    s.tier = 0;
    sfx.chargeStop();
    sfx.sfxLaunch(ratio);
    launch(speed, 0);
  });

  function land() {
    s.state = 'grace';
    s.graceTimer = 0;
    // Two sounds, deliberately: the thud is the physical landing, the tick is
    // the window opening. They coincide, but the tick is the one to press on.
    sfx.sfxLand();
    sfx.sfxWindowOpen();
  }

  // An unpressed landing is NOT a failure state. The rabbit keeps hopping
  // at a mildly decayed speed, so a missed beat costs momentum and the
  // combo rather than ending the run. Perfect Hop is the reward for good
  // timing, not the price of staying in the race.
  function coast() {
    s.lastHopWasPerfect = false;
    s.earlyPress = false;
    s.tier = Math.max(0, s.tier - 1);
    sfx.sfxCoast();
    launch(speedForTier(s.tier), s.tier);
  }

  function applyCrouchVisual(amount) {
    if (!squashPivot) return; // real art will drive this via AnimationMixer instead
    squashPivot.scale.set(
      1 + (CROUCH_SCALE_XZ - 1) * amount,
      1 - (1 - CROUCH_SCALE_Y) * amount,
      1 + (CROUCH_SCALE_XZ - 1) * amount
    );
  }

  const _pos = new THREE.Vector3();
  const _tan = new THREE.Vector3();

  /** Move along the centerline, handling grass, buffs and lap rollover. */
  function advance(dt, factor) {
    // lineGain is what makes steering matter: cutting the inside of a bend
    // covers more centerline progress per second, running wide covers less.
    // The grass penalty is the counterweight - cut too hard and you leave
    // the track, which costs far more than the line ever gains.
    s.lineGain = track.lineGain(s.progress, s.lateral);
    const rate = (s.onTrack ? 1 : GRASS_FACTOR) * s.buffMul * factor * s.lineGain;
    s.prevProgress = s.progress;
    s.progress = track.wrapProgress(s.progress + s.forwardSpeed * dt * rate);
    if (s.progress < s.prevProgress - track.totalLength * 0.5) s.lapCount++;
  }

  function update(dt) {
    const now = performance.now();

    if (s.buffTimer > 0) {
      s.buffTimer -= dt * 1000;
      if (s.buffTimer <= 0) { s.buffTimer = 0; s.buffMul = 1; }
    }

    if (s.state === 'charging') {
      s.chargeRatio = Math.min((now - s.chargeStart) / CHARGE_MAX_MS, 1);
      sfx.chargeUpdate(s.chargeRatio);
      applyCrouchVisual(0.15 + s.chargeRatio * 0.85);
    } else if (s.state === 'air') {
      applyCrouchVisual(0);
      const steer = input.state.steerAxis * STEER_TO_LATERAL;
      s.lateral = track.clampLateral(s.lateral + steer * STEER_SPEED * dt);
      s.onTrack = track.isOnTrack(s.lateral);
      advance(dt, 1);
      s.airTime += dt;
      if (s.airTime >= s.airDuration) {
        s.airTime = s.airDuration;
        land();
      }
    } else if (s.state === 'grace') {
      applyCrouchVisual(0);
      // Keep advancing while the Perfect window is open. The AI has no such
      // window (ai.js relaunches the same frame it lands), so freezing the
      // player here charged a 200ms toll per landing that no opponent paid.
      advance(dt, GRACE_ROLL);
      s.graceTimer += dt;
      if (s.graceTimer * 1000 > PERFECT_WINDOW_MS) {
        coast();
      }
    } else if (s.state === 'stumble') {
      applyCrouchVisual(0.3);
      s.stumbleTimer += dt;
      if (s.stumbleTimer * 1000 >= STUMBLE_MS) {
        s.state = 'idle';
      }
    } else {
      applyCrouchVisual(0);
    }

    // Place the rabbit on the track centerline (+ lateral offset), facing
    // the direction of travel, with a parabolic hop arc added on top.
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

    const animName = s.state === 'charging' ? 'Charge'
      : (s.state === 'air' || s.state === 'grace') ? 'Hop' : 'Idle';
    anim.play(animName);
    anim.update(dt);
    trail.update(dt, group.position, s.tier);
  }

  /**
   * Where this hop will put the rabbit down, assuming the current steer is
   * held. Now that the racing line decides the race, the player has to be
   * able to see whether they are about to land on the grass - mid-air they
   * have no other way to judge it.
   */
  function getLandingPrediction() {
    if (s.state !== 'air') return null;
    const remain = Math.max(0, s.airDuration - s.airTime);
    // Must use the same conversion, or the landing marker predicts the
    // mirror image of where the rabbit is actually going to come down.
    const steer = input.state.steerAxis * STEER_TO_LATERAL;
    const lateral = track.clampLateral(s.lateral + steer * STEER_SPEED * remain);
    const onTrack = track.isOnTrack(lateral);
    // Use the gain at the CURRENT point as an approximation; integrating the
    // changing curvature over the remaining arc would be more exact but the
    // marker only has to be right to within a rabbit's width.
    const rate = (onTrack ? 1 : GRASS_FACTOR) * s.buffMul * s.lineGain;
    const progress = track.wrapProgress(s.progress + s.forwardSpeed * remain * rate);
    return { progress, lateral, onTrack, remain };
  }

  return {
    group,
    update,
    getLandingPrediction,
    isPlayer: true,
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
    /** Shoved sideways by a racer sharing the same bit of track. */
    nudgeLateral(d) { s.lateral = track.clampLateral(s.lateral + d); },
    getHud() {
      return {
        speed: s.forwardSpeed,
        tier: s.tier,
        state: s.state,
        chargeRatio: s.chargeRatio,
        onTrack: s.onTrack,
        // 0..1 approach to touchdown; 1 means "landing now". Lets the HUD
        // telegraph the Perfect window instead of making the player guess
        // it from the hop animation alone.
        landApproach: s.state === 'air' ? s.airTime / s.airDuration
          : (s.state === 'grace' ? 1 : 0),
        graceOpen: s.state === 'grace',
        earlyPress: s.earlyPress,
        lineGain: s.lineGain,
        lateral: s.lateral,
        steerAxis: input.state.steerAxis,
      };
    },
  };
}
