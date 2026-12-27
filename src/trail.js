// Lightweight speed-tier trail effect: a fixed-size pool of additive
// billboard sprites, recycled round-robin so this never allocates per
// frame. Emission rate + size + color ramp up with the hop tier (0..3) so
// higher combo chains visibly "pop" more without needing real GPU particles.
import * as THREE from 'three';

const POOL_SIZE = 40;
const TIER_COLOR = [0x8adfff, 0x8adfff, 0xff9a3a, 0xff5a5a]; // tier 0..3
const TIER_RATE = [0, 22, 36, 55]; // particles/sec

// A soft radial-falloff dot (not a hard-edged square) so the additive trail
// reads as a glow instead of a field of flat tiles.
let _dotTex = null;
function getDotTexture() {
  if (_dotTex) return _dotTex;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  _dotTex = new THREE.CanvasTexture(canvas);
  return _dotTex;
}

export function createTrail(scene) {
  const dotTex = getDotTexture();
  const pool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const mat = new THREE.SpriteMaterial({
      map: dotTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    scene.add(sprite);
    pool.push({ sprite, life: 0, maxLife: 0.01, baseScale: 0.3 });
  }
  let cursor = 0;
  let emitAccum = 0;

  function emit(position, tier) {
    const p = pool[cursor];
    cursor = (cursor + 1) % POOL_SIZE;
    p.life = 0;
    p.maxLife = 0.35 + tier * 0.12;
    p.baseScale = 0.28 + tier * 0.12;
    p.sprite.material.color.setHex(TIER_COLOR[Math.min(tier, 3)]);
    p.sprite.material.opacity = 0.55;
    p.sprite.visible = true;
    p.sprite.position.set(
      position.x + (Math.random() - 0.5) * 0.25,
      position.y + 0.25 + (Math.random() - 0.5) * 0.15,
      position.z + (Math.random() - 0.5) * 0.25
    );
    p.sprite.scale.setScalar(p.baseScale);
  }

  function update(dt, position, tier) {
    const rate = TIER_RATE[Math.min(Math.max(tier, 0), 3)];
    if (rate > 0) {
      emitAccum += dt * rate;
      while (emitAccum >= 1) {
        emitAccum -= 1;
        emit(position, tier);
      }
    } else {
      emitAccum = 0;
    }
    for (const p of pool) {
      if (!p.sprite.visible) continue;
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) { p.sprite.visible = false; continue; }
      p.sprite.material.opacity = 0.55 * (1 - t);
      p.sprite.scale.setScalar(p.baseScale * (1 - t * 0.4));
    }
  }

  return { update };
}
