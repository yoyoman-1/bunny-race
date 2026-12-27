// Shared toon-shading helpers: a stepped gradient ramp (used by every
// MeshToonMaterial in the scene so lighting reads as flat cartoon bands
// instead of a smooth PBR gradient) and a traversal helper that converts
// any subtree's materials to MeshToonMaterial in place, preserving the
// original color/map/transparency so this works identically on fallback
// procedural geometry and on real .glb art.
import * as THREE from 'three';

let _ramp = null;

/** 3-step NdotL gradient map, nearest-filtered so bands stay crisp. */
export function getToonRamp() {
  if (_ramp) return _ramp;
  const steps = [95, 180, 255]; // dark / mid / lit bands
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => {
    data[i * 4 + 0] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  });
  const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace; // this is a lookup table, not color data
  tex.needsUpdate = true;
  _ramp = tex;
  return tex;
}

const _hsl = { h: 0, s: 0, l: 0 };
/**
 * Nudges a pastel/washed-out source color toward the punchier, more
 * saturated flat colors a toon/cel style reads best with - ACES tonemapping
 * plus a soft ambient otherwise leaves low-chroma glTF art looking grayish.
 */
function vivify(color) {
  const c = color.clone();
  c.getHSL(_hsl);
  _hsl.s = Math.min(1, _hsl.s * 1.45 + 0.08);
  _hsl.l = THREE.MathUtils.clamp(_hsl.l * 0.94, 0.08, 0.92);
  c.setHSL(_hsl.h, _hsl.s, _hsl.l);
  return c;
}

/**
 * Converts every mesh material under `root` to MeshToonMaterial sharing the
 * single gradient ramp above. Safe to call on fallback procedural geometry
 * (simple MeshStandardMaterial) and on loaded .glb scenes (possibly
 * textured/vertex-colored) alike - whatever isn't present on the source
 * material (map, vertex colors, alpha) just falls back to toon defaults.
 */
export function toonify(root, { castShadow = true, receiveShadow = false } = {}) {
  const ramp = getToonRamp();
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline) return;
    const toToon = (m) => {
      if (!m || m.isMeshToonMaterial) return m;
      return new THREE.MeshToonMaterial({
        color: m.color ? vivify(m.color) : 0xffffff,
        map: m.map || null,
        gradientMap: ramp,
        transparent: !!m.transparent,
        opacity: m.opacity != null ? m.opacity : 1,
        alphaTest: m.alphaTest || 0,
        side: m.side != null ? m.side : THREE.FrontSide,
        vertexColors: !!m.vertexColors,
      });
    };
    o.material = Array.isArray(o.material) ? o.material.map(toToon) : toToon(o.material);
    o.castShadow = castShadow;
    o.receiveShadow = receiveShadow;
  });
}
