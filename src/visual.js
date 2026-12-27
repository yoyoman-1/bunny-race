// Shared helper for driving a rabbit's AnimationMixer (real art) from game
// state. No-ops cleanly when rabbitAsset has no mixer (fallback geometry),
// so player.js/ai.js can call this unconditionally either way.
import * as THREE from 'three';

export function createAnimDriver(rabbitAsset) {
  const mixer = rabbitAsset.mixer;
  const actions = rabbitAsset.actions;
  let current = null;

  function play(name) {
    if (!mixer || !actions[name] || current === name) return;
    if (current && actions[current]) actions[current].fadeOut(0.15);
    const next = actions[name];
    next.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.15).play();
    current = name;
  }

  function update(dt) {
    if (mixer) mixer.update(dt);
  }

  return { play, update, get hasAnimations() { return !!mixer; } };
}
