// Gradient sky dome: a big inward-facing sphere shaded top->bottom so the
// horizon reads as bright and the zenith as a deeper, saturated blue - much
// more "Animal Crossing" than a flat background color. Kept centered on the
// camera every frame so it always reads as an infinitely distant backdrop
// no matter where the track carries the player.
import * as THREE from 'three';

export function createSky(scene, { top = 0x2f8fe0, bottom = 0xdcf4ff, offset = 12, exponent = 0.6 } = {}) {
  const uniforms = {
    topColor: { value: new THREE.Color(top) },
    bottomColor: { value: new THREE.Color(bottom) },
    offset: { value: offset },
    exponent: { value: exponent },
  };
  const geo = new THREE.SphereGeometry(220, 20, 14);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition + vec3(0.0, offset, 0.0)).y;
        gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    // Left to tonemap like everything else (ACES + same exposure) so the
    // horizon where fogged terrain meets the dome doesn't show a seam.
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.renderOrder = -10;
  dome.name = 'sky-dome';
  scene.add(dome);
  return { mesh: dome, uniforms };
}
