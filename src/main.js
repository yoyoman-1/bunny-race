import * as THREE from 'three';
import { loadRabbit, loadProps } from './assets.js?v=25';
import { createTrack } from './track.js?v=25';
import { createInput } from './input.js?v=25';
import { createPlayer } from './player.js?v=25';
import { createAI, AI_CONFIGS } from './ai.js?v=25';
import { createRace, LAPS } from './race.js?v=25';
import { createItems } from './items.js?v=25';
import { createSky } from './sky.js?v=25';
import { createImpactFX, createTimingCue, createLandingMarker, createSpeedStreaks } from './fx.js?v=25';
import { createWorld } from './world.js?v=25';
import * as sfx from './audio.js?v=25';
import { decorateTrack } from './decorate.js?v=25';

const stageEl = document.getElementById('stage');
const loadMsg = document.getElementById('loadMsg');
const speedLabel = document.getElementById('speedLabel');
const stateLabel = document.getElementById('stateLabel');
const lapLabel = document.getElementById('lapLabel');
const standingsEl = document.getElementById('standings');
const chargeRingFg = document.getElementById('chargeRingFg');
const flashOverlay = document.getElementById('flashOverlay');
const finishScreen = document.getElementById('finishScreen');
const finishTable = document.getElementById('finishTable');
const restartBtn = document.getElementById('restartBtn');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const controlHint = document.getElementById('controlHint');
const RING_CIRC = 264;

restartBtn.addEventListener('click', () => window.location.reload());

// Both buttons live inside #stage, which has its own pointerdown listener
// (charge-on-press). A pointerdown on a descendant still bubbles up to that
// listener regardless of the button's own pointer-events value, so without
// stopping it here, tapping/clicking either button would also fire a charge
// press on the stage underneath it. Stop it at the button itself.
function stopBubble(e) { e.stopPropagation(); }
restartBtn.addEventListener('pointerdown', stopBubble);
fullscreenBtn.addEventListener('pointerdown', stopBubble);

// Fullscreen toggle - useful on both desktop (reclaim the browser chrome)
// and mobile (hide the address bar). Button stays put even if fullscreen
// isn't supported/denied; it just silently no-ops.
fullscreenBtn.addEventListener('click', () => {
  if (document.fullscreenElement) {
    document.exitFullscreen?.();
  } else {
    document.getElementById('app').requestFullscreen?.().catch(() => {});
  }
});

// Desktop players don't have the touch-game affordances baked into their
// expectations; show a quick one-line reminder of the controls that fades
// out on first input. Phrased differently for touch vs. mouse/keyboard.
const HAS_TOUCH = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
controlHint.textContent = HAS_TOUCH
  ? '長按蓄力，放開彈跳　▸　白圈縮到底的瞬間再按一下＝加速'
  : '空白鍵或滑鼠左鍵按住蓄力，放開彈跳　▸　白圈縮到底的瞬間再按一下＝加速';
let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  controlHint.classList.add('hidden');
}
setTimeout(hideHint, 8000);

// --- sizing: phones/narrow-portrait windows keep the original fixed 9:16
// box untouched. Landscape/desktop windows now fill the whole viewport
// instead of being letterboxed into a thin portrait strip - a 3D scene
// doesn't need a locked aspect ratio, only a locked *vertical* FOV (see
// camera setup below: three.js's PerspectiveCamera `fov` ctor arg is the
// vertical FOV, so letting aspect follow the real window only ever widens
// or narrows the *horizontal* FOV - how far down the track you can see
// stays identical on every device). ---
const ASPECT = 9 / 16;
const BASE_FOV = 62;
const MAX_FOV = 80;
// Horizontal field held constant on portrait screens: 62 vertical inside the
// old 9:16 box works out to ~37 degrees horizontal, so keep that.
const PORTRAIT_HFOV = 37;
const RAD = Math.PI / 180;
function vFovForHFov(hFovDeg, aspect) {
  return (2 * Math.atan(Math.tan((hFovDeg * RAD) / 2) / aspect)) / RAD;
}
// Declared HERE, above layoutStage/resize, because resize() is called during
// module evaluation. Declaring it further down put it in the temporal dead
// zone at that moment, which aborted the whole module before boot() ran.
let baseFov = BASE_FOV;

function layoutStage() {
  const ww = window.innerWidth;
  const wh = window.innerHeight;
  // Full-bleed on every shape of screen. The portrait branch used to letterbox
  // into a fixed 9:16 box, which made sense when phones were 16:9 and is pure
  // waste now that they are 19.5:9 or taller - measured on a 390x844 viewport
  // it threw away 151px, an 18% band of dead space top and bottom.
  stageEl.style.width = `${ww}px`;
  stageEl.style.height = `${wh}px`;
  return { w: ww, h: wh };
}

// HUD sizing: scale relative to the stage's own shorter side instead of the
// raw viewport. This is the actual fix for the known `vw`-overlap bug (see
// PROGRESS.md): `vw` is always relative to the *window*, which only ever
// matched the stage's own size on phones (where the stage nearly fills the
// window) - on a wide-but-short desktop window the stage is now full-bleed
// too, so the limiting dimension is height, not width, and a width-relative
// unit way overshoots. --ui-scale is 1 at a common phone stage width (390px)
// and tracks min(stageW, stageH) everywhere else, clamped to sane bounds.
const UI_REFERENCE = 390;
function updateUiScale(w, h) {
  const scale = Math.min(w, h) / UI_REFERENCE;
  const clamped = Math.max(0.8, Math.min(2.2, scale));
  document.documentElement.style.setProperty('--ui-scale', clamped.toFixed(4));
}

// Kept deliberately a touch dimmer than a pure pale-white: a fog/horizon
// color that's brighter than everything around it (terrain *and* the sky's
// own gradient) reads as a glowing seam right at the horizon line even once
// the colors match exactly, because brightness - not just hue - has to be
// continuous across that boundary too.
const FOG_COLOR = 0xb9d9e8;
const scene = new THREE.Scene();
// Density 0.024 was ~76% opaque at 50 units and total by 100 - it erased the
// entire world and left a flat white band at the horizon. 0.0075 keeps the
// soft depth cue while letting the terrain, trees and hills actually be seen.
scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0075);
const sky = createSky(scene, { top: 0x2f78c8, bottom: FOG_COLOR, offset: 4, exponent: 0.9 });

const camera = new THREE.PerspectiveCamera(62, ASPECT, 0.1, 900);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
// VSMShadowMap (not PCFSoftShadowMap) is what actually honors shadow.radius
// for a soft blur in this three.js version - PCFSoftShadowMap's kernel is a
// fixed size regardless of radius, which is why the shadow stayed hard-edged
// after just raising radius/blurSamples under PCFSoftShadowMap.
renderer.shadowMap.type = THREE.VSMShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
stageEl.appendChild(renderer.domElement);

function resize() {
  const { w, h } = layoutStage();
  renderer.setSize(w, h, true);
  camera.aspect = w / h;
  // Which FOV stays fixed depends on the shape of the screen, and it matters
  // for fairness: pinning the VERTICAL field on a tall phone would narrow the
  // horizontal view until the track edges fell off-screen, so on portrait we
  // pin the HORIZONTAL field instead and let the extra height show more sky
  // and more road ahead. Landscape keeps the fixed vertical field, so a wide
  // desktop window never sees further down the track than a phone does.
  camera.fov = w >= h ? BASE_FOV : vFovForHFov(PORTRAIT_HFOV, camera.aspect);
  baseFov = camera.fov;
  camera.updateProjectionMatrix();
  updateUiScale(w, h);
}
window.addEventListener('resize', resize);
resize();

// Toon shading reads its stepped bands from directional NdotL; keep ambient
// a bit higher than "physically correct" anyway - a cartoon shadow should be
// a soft tinted patch, not a near-black cutout, so lifting ambient fill
// doubles as softening the shadowed side of everything, props included.
const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4a7a3a, 0.75);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff3d6, 1.7);
sun.position.set(8, 16, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 40;
sun.shadow.camera.left = -16;
sun.shadow.camera.right = 16;
sun.shadow.camera.top = 16;
sun.shadow.camera.bottom = -16;
sun.shadow.bias = -0.0015;
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 12; // VSMShadowMap: genuinely blurs the shadow edge, unlike PCFSoft's fixed kernel
scene.add(sun);
scene.add(sun.target);

// Cool rim/fill light from the opposite side so the toon-shaded rabbits read
// as more three-dimensional without flattening the shadow side to black.
const rim = new THREE.DirectionalLight(0x9fd3ff, 0.45);
rim.position.set(-10, 7, -9);
scene.add(rim);

const SUN_OFFSET = new THREE.Vector3(8, 16, 6);
function updateSun(focusPos) {
  sun.position.copy(focusPos).add(SUN_OFFSET);
  sun.target.position.copy(focusPos);
  sun.target.updateMatrixWorld();
}

const track = createTrack(scene);
const input = createInput(stageEl);
const world = createWorld(scene, track);
const fx = createImpactFX(scene);
const timingCue = createTimingCue(scene);
const landingMarker = createLandingMarker(scene);
const speedStreaks = createSpeedStreaks(scene);
const _predPos = new THREE.Vector3();
const _predTan = new THREE.Vector3();
input.onPress(hideHint);
// Browsers will not start an AudioContext outside a user gesture, so the
// very first press is what actually brings the sound online.
input.onPress(sfx.unlockAudio);

const muteBtn = document.getElementById('muteBtn');
muteBtn.addEventListener('click', (e) => {
  // The button sits inside #stage, so without this the click would also be
  // read as a charge press - the same trap the fullscreen button hit.
  e.stopPropagation();
  sfx.unlockAudio();
  sfx.setMuted(!sfx.isMuted());
  muteBtn.textContent = sfx.isMuted() ? '🔇' : '🔊';
});
muteBtn.addEventListener('pointerdown', (e) => e.stopPropagation());

let player = null;
let aiRacers = [];
let items = null;
let race = null;
let finishShown = false;
const clock = new THREE.Clock();
const camPos = new THREE.Vector3(0, 7.5, -14);
const camLookAhead = new THREE.Vector3();
const fwdDir = new THREE.Vector3(0, 0, 1);
let camInit = false;
let lastHudTier = 0;
let lastRank = 0;
let flashTimer = 0;
let shake = 0;

function updateCamera(dt) {
  if (!player) return;
  player.group.getWorldDirection(fwdDir); // local -Z world direction == facing
  const targetPos = player.group.position.clone()
    .addScaledVector(fwdDir, -12.5)
    .add(new THREE.Vector3(0, 6.5, 0));
  const lerpAmt = camInit ? 1 - Math.pow(0.0001, dt) : 1;
  camPos.lerp(targetPos, lerpAmt);
  camInit = true;
  camera.position.copy(camPos);
  // Look further down the track (not just at the rabbit) so upcoming curves
  // are readable - a portrait screen's main advantage is seeing what's ahead.
  camLookAhead.copy(player.group.position).addScaledVector(fwdDir, 11).add(new THREE.Vector3(0, 1.4, 0));
  camera.lookAt(camLookAhead);

  // Subtle speed sensation: FOV widens as the hop tier climbs, eases back at idle/grounded.
  const hud = player.getHud();
  const tierRatio = Math.min(hud.tier / 3, 1);
  const targetFov = baseFov + (MAX_FOV - BASE_FOV) * tierRatio;
  camera.fov += (targetFov - camera.fov) * (1 - Math.pow(0.0005, dt));
  camera.updateProjectionMatrix();

  // Shake impulse, decaying. Sampled from sine pairs rather than random so
  // it reads as a kick rather than as noise.
  if (shake > 0) {
    shake = Math.max(0, shake - dt * 3.4);
    const t = performance.now() * 0.001;
    const amp = shake * shake * 0.34;
    camera.position.x += Math.sin(t * 47) * amp;
    camera.position.y += Math.sin(t * 61 + 1.3) * amp;
  }
}

function updateHud() {
  if (!player) return;
  const hud = player.getHud();
  speedLabel.textContent = `SPEED ${hud.speed.toFixed(1)}   ${'◆'.repeat(hud.tier)}${'◇'.repeat(3 - hud.tier)}`;
  stateLabel.textContent = hud.state.toUpperCase() + (hud.onTrack === false ? '  (GRASS)' : '');
  const ratio = hud.state === 'charging' ? hud.chargeRatio : 0;
  chargeRingFg.setAttribute('stroke-dashoffset', String(RING_CIRC * (1 - ratio)));
  chargeRingFg.setAttribute('stroke', hud.tier >= 3 ? '#ff5a5a' : hud.tier >= 2 ? '#ff9a3a' : hud.tier >= 1 ? '#ffd24a' : '#8adfff');

  // A Perfect Hop bumps the tier up; celebrate the rising edge with a quick
  // flash + expanding ground ring. Pure presentation, reads tier only.
  if (hud.tier > lastHudTier) {
    flashTimer = 1;
    fx.trigger(player.group.position);
    shake = Math.min(1, 0.45 + hud.tier * 0.18);
  }
  lastHudTier = hud.tier;

  if (!race) return;
  const playerLap = Math.min(player.getRaceState().lapCount + 1, LAPS);
  lapLabel.textContent = `LAP ${playerLap}/${LAPS}`;
  const standings = race.getStandings();
  standingsEl.innerHTML = standings
    .map((r) => `<div class="${r.isPlayer ? 'me' : ''}">${r.rank}. ${r.name}</div>`)
    .join('');

  // Overtaking used to be a silent change of text in the corner. Give the
  // moment a sound so it registers while the player's eyes are on the track.
  const myRank = standings.find((r) => r.isPlayer)?.rank;
  if (myRank && lastRank && myRank !== lastRank) sfx.sfxOvertake(myRank < lastRank);
  if (myRank) lastRank = myRank;

  if (race.isOver && !finishShown) {
    finishShown = true;
    showFinishScreen();
  }
}

function formatTime(ms) {
  if (ms == null) return '--:--';
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const sec = (totalSec % 60).toFixed(2);
  return `${m}:${sec.padStart(5, '0')}`;
}

function showFinishScreen() {
  const results = race.getResults();
  finishTable.innerHTML = results
    .map((r) => `<tr class="${r.isPlayer ? 'me' : ''}"><td>${r.rank}</td><td>${r.name}</td><td>${formatTime(r.timeMs)}</td><td>連段 Tier ${r.bestTier}</td></tr>`)
    .join('');
  finishScreen.style.display = 'flex';
  const me = results.find((r) => r.isPlayer);
  sfx.chargeStop(); // the charge tone must not survive into the results screen
  sfx.sfxFinish(me ? me.rank === 1 : false);
  // Crossing the line used to cut straight to a table. Give it a moment.
  shake = 1;
  flashTimer = 1;
  if (player) {
    fx.trigger(player.group.position);
    setTimeout(() => player && fx.trigger(player.group.position), 130);
    setTimeout(() => player && fx.trigger(player.group.position), 260);
  }
}

// Racers used to pass straight through one another, which made a pack look
// like a double exposure. Push overlapping pairs apart sideways instead of
// doing real collision: a hard stop would wreck the hop rhythm the whole
// game is built on, and the rhythm matters more than the physics.
const JOSTLE_PROGRESS = 2.4; // how close along the track counts as "same place"
const JOSTLE_LATERAL = 1.6;  // ...and how close across it
function separateRacers(dt) {
  if (!player || !aiRacers.length) return;
  const all = [player, ...aiRacers];
  const states = all.map((r) => r.getRaceState());
  const half = track.totalLength / 2;
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      let dp = states[i].progress - states[j].progress;
      // Wrap: two racers either side of the start line are neighbours.
      if (dp > half) dp -= track.totalLength;
      if (dp < -half) dp += track.totalLength;
      if (Math.abs(dp) > JOSTLE_PROGRESS) continue;
      const dl = states[i].lateral - states[j].lateral;
      if (Math.abs(dl) > JOSTLE_LATERAL) continue;
      const dir = dl === 0 ? (i % 2 ? 1 : -1) : Math.sign(dl);
      const overlap = JOSTLE_LATERAL - Math.abs(dl);
      const push = overlap * dt * 3.2;
      all[i].nudgeLateral(dir * push);
      all[j].nudgeLateral(-dir * push);
    }
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  input.update(dt);
  if (player) player.update(dt);
  for (const ai of aiRacers) ai.update(dt);
  if (items) items.update(dt, [player, ...aiRacers]);
  separateRacers(dt);
  if (race) race.update();
  updateCamera(dt);
  if (player) updateSun(player.group.position);
  sky.mesh.position.copy(camera.position);
  world.update(dt, camera.position);
  fx.update(dt);
  if (player) {
    const h = player.getHud();
    timingCue.update(
      player.group.position,
      h.landApproach,
      h.graceOpen,
      h.state === 'air' || h.state === 'grace'
    );
    const pred = player.getLandingPrediction();
    if (pred) {
      track.getFrame(pred.progress, pred.lateral, _predPos, _predTan);
      // Hidden right at the end of the arc: by then the timing ring has
      // converged on the same spot and two overlapping markers just fight.
      landingMarker.update(_predPos, pred.onTrack, pred.remain > 0.12);
    } else {
      landingMarker.update(_predPos, true, false);
    }
    speedStreaks.update(dt, camera, h.tier);
  }
  updateHud();
  if (flashTimer > 0) {
    flashTimer = Math.max(0, flashTimer - dt * 4.5);
    flashOverlay.style.opacity = String(flashTimer * 0.35);
  }
  renderer.render(scene, camera);
}

// Four identical beige rabbits made the field unreadable - you could not tell
// which one was you without checking the standings list. One colour each.
const PLAYER_FUR = 0xe8b46a;
const AI_FUR = [0x9fb8d8, 0xd98f8f, 0x6f6a7d];

async function boot() {
  const rabbitAsset = await loadRabbit({ furColor: PLAYER_FUR });
  player = createPlayer(scene, track, input, rabbitAsset);

  const aiAssets = await Promise.all(AI_CONFIGS.map((_, i) => loadRabbit({ furColor: AI_FUR[i % AI_FUR.length] })));
  aiRacers = AI_CONFIGS.map((cfg, i) => createAI(scene, track, aiAssets[i], cfg, (i - 1) * 2.6));

  const propsAsset = await loadProps();
  items = createItems(scene, track, propsAsset);
  decorateTrack(scene, track, propsAsset);
  race = createRace(track.totalLength, [player, ...aiRacers]);

  loadMsg.remove();
  window.__game = { player, aiRacers, track, scene, race, items, renderer, camera }; // debug hook for manual/automated testing
  animate();
}

boot();
