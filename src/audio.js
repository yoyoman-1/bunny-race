// All sound is synthesised with the Web Audio API - no audio files, nothing
// downloaded, nothing to load before the race starts.
//
// Why this matters more than it looks: the whole game hangs on hitting a
// 200ms window, and before this the only cue was a ring on the ground. Ears
// judge rhythm far more precisely than eyes, and the player's eyes should be
// on the corner ahead, not on their own feet. The landing tick and the rising
// Perfect ping are the real timing interface; the ring is now the backup.
//
// Browsers refuse to start audio without a user gesture, so the context stays
// suspended until the first press and every call is a no-op before then.

let ctx = null;
let master = null;
let muted = false;

/** Called from the first real user gesture (press/keydown). Safe to re-call. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
}
export function isMuted() { return muted; }

const ready = () => ctx && ctx.state === 'running' && !muted;

/**
 * One enveloped oscillator.
 * @param {number} freq      starting frequency in Hz
 * @param {number} dur       total length in seconds
 * @param {object} [opt]     type, gain, toFreq (pitch glide), delay, detune
 */
function tone(freq, dur, opt = {}) {
  if (!ready()) return;
  const {
    type = 'sine', gain = 0.3, toFreq = null, delay = 0, attack = 0.005,
  } = opt;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (toFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(1, toFreq), t0 + dur);
  // Exponential decay, not linear: a linear tail on a short blip reads as a
  // click at the cutoff rather than as a note dying away.
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

let noiseBuffer = null;
function getNoise() {
  if (!noiseBuffer) {
    const len = Math.floor(ctx.sampleRate * 0.5);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

/** Filtered noise burst - used for impacts, scuffs and splats. */
function noise(dur, { freq = 600, q = 1, gain = 0.3, type = 'lowpass', delay = 0 } = {}) {
  if (!ready()) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = getNoise();
  const filt = ctx.createBiquadFilter();
  filt.type = type;
  filt.frequency.setValueAtTime(freq, t0);
  filt.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filt).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

// --- the charge tone: a single oscillator held for as long as the button is,
// its pitch tracking how far the power ring has filled. Gives the charge a
// readable "how loaded am I" value without looking at the HUD.
let chargeOsc = null;
let chargeGain = null;
export function chargeStart() {
  if (!ready() || chargeOsc) return;
  chargeOsc = ctx.createOscillator();
  chargeGain = ctx.createGain();
  chargeOsc.type = 'triangle';
  chargeOsc.frequency.setValueAtTime(180, ctx.currentTime);
  chargeGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  chargeGain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.05);
  chargeOsc.connect(chargeGain).connect(master);
  chargeOsc.start();
}
export function chargeUpdate(ratio) {
  if (!chargeOsc) return;
  chargeOsc.frequency.setTargetAtTime(180 + ratio * 400, ctx.currentTime, 0.02);
}
export function chargeStop() {
  if (!chargeOsc) return;
  const t = ctx.currentTime;
  chargeGain.gain.cancelScheduledValues(t);
  chargeGain.gain.setValueAtTime(Math.max(chargeGain.gain.value, 0.0001), t);
  chargeGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  chargeOsc.stop(t + 0.1);
  chargeOsc = null;
  chargeGain = null;
}

// --- game events ---

/** Launch off the ground. Harder charge = meatier thump. */
export function sfxLaunch(power = 0.5) {
  noise(0.1, { freq: 300 + power * 500, gain: 0.18 + power * 0.12 });
  tone(140 + power * 80, 0.12, { type: 'triangle', gain: 0.16, toFreq: 90 });
}

/** Touchdown: the beat the player is timing against. Must be crisp. */
export function sfxLand() {
  noise(0.07, { freq: 420, gain: 0.22 });
}

/** The Perfect window opening - a dry tick, deliberately plain so it reads
 *  as a metronome rather than as a reward. */
export function sfxWindowOpen() {
  tone(1750, 0.035, { type: 'square', gain: 0.07 });
}

/** Perfect Hop. Pitch climbs with the tier so a chain is audibly a chain. */
export function sfxPerfect(tier) {
  const scale = [523.25, 659.25, 783.99, 1046.5];
  const f = scale[Math.min(tier, scale.length - 1)];
  tone(f, 0.17, { type: 'sine', gain: 0.3 });
  tone(f * 2, 0.1, { type: 'sine', gain: 0.1, delay: 0.012 });
}

/** Missed the window - a soft downward scuff, not a punishing buzzer. */
export function sfxCoast() {
  tone(300, 0.14, { type: 'sine', gain: 0.12, toFreq: 180 });
  noise(0.1, { freq: 900, gain: 0.07, type: 'bandpass', q: 1.5 });
}

/** Pressed mid-air: a dull, slightly sour thud so mashing feels wrong. */
export function sfxEarly() {
  tone(110, 0.13, { type: 'sawtooth', gain: 0.1, toFreq: 80 });
}

export function sfxCarrot() {
  tone(659.25, 0.09, { type: 'triangle', gain: 0.22 });
  tone(987.77, 0.14, { type: 'triangle', gain: 0.22, delay: 0.07 });
}

export function sfxMud() {
  noise(0.22, { freq: 260, gain: 0.3 });
  tone(90, 0.2, { type: 'sine', gain: 0.14, toFreq: 55 });
}

/** Position change, so an overtake is felt and not just read off the HUD. */
export function sfxOvertake(gained) {
  if (gained) {
    tone(587.33, 0.08, { type: 'triangle', gain: 0.14 });
    tone(880, 0.1, { type: 'triangle', gain: 0.14, delay: 0.06 });
  } else {
    tone(440, 0.08, { type: 'triangle', gain: 0.11 });
    tone(329.63, 0.12, { type: 'triangle', gain: 0.11, delay: 0.06 });
  }
}

export function sfxFinish(won) {
  const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 440, 392];
  notes.forEach((f, i) => tone(f, 0.3, { type: 'triangle', gain: 0.26, delay: i * 0.11 }));
}

export function sfxCountdown(last) {
  tone(last ? 880 : 440, last ? 0.3 : 0.12, { type: 'triangle', gain: 0.25 });
}
