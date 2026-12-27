// Toon-style black outlines via the "inverted hull" technique: for every
// mesh in a subtree we add a back-face sibling mesh that extrudes its
// vertices outward along the normal (in view space, scaled by distance so
// the line stays a roughly constant screen-space width near or far) and
// renders solid black behind the original surface.
//
// Skinned meshes (the rabbit) get a skinned outline copy bound to the same
// skeleton, built from three.js's own skinning shader chunks, so the shell
// deforms with the animation instead of staying a static static silhouette.
import * as THREE from 'three';

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <skinning_pars_vertex>
uniform float thickness;
uniform float maxDist;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  // NOT <defaultnormal_vertex>: that chunk negates the normal under
  // FLIP_SIDED, which three.js auto-defines for any BackSide material (this
  // one, deliberately, for the standard inverted-hull look). We need the
  // true outward normal regardless of which side we render, or the shell
  // extrudes inward and hides inside the mesh instead of past its silhouette.
  vec3 transformedNormal = normalMatrix * objectNormal;

  #include <begin_vertex>
  #include <skinning_vertex>

  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vec3 viewNormal = normalize(transformedNormal);
  // Scaling by view depth keeps the line a constant SCREEN width - correct
  // for the racers, ruinous for background scenery: a tree 150 units out is
  // ~20px tall, so a constant 3px outline swallows it into a black spike.
  // Clamping the depth term lets the line shrink in screen space once an
  // object is far enough away to be pure silhouette.
  float dist = clamp(-mvPosition.z, 1.0, maxDist);
  mvPosition.xyz += viewNormal * thickness * dist;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform vec3 outlineColor;
#include <common>
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(outlineColor, 1.0);
  #include <fog_fragment>
}
`;

/** One shared material per (thickness,color) pair keeps draw calls cheap to sort. */
export function createOutlineMaterial(thickness = 0.012, color = 0x14161d, maxDist = 45) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        thickness: { value: thickness },
        outlineColor: { value: new THREE.Color(color) },
        maxDist: { value: maxDist },
      },
    ]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    fog: true,
    // The extrusion is deliberately small (so thin parts like ears, or small
    // distant racers, don't get swallowed into a solid black blob) - too
    // small, though, to reliably win the depth test against the original
    // surface's own silhouette-adjacent triangles (z-fighting at grazing
    // angles, where the extrusion's view-space depth delta is near zero).
    // A polygon offset fixes that without needing a bigger extrusion: it
    // pushes the shell's depth value away from the camera by a fixed bias,
    // so it loses to the real surface everywhere *except* right at the
    // silhouette rim, where nothing else is drawn and it wins trivially.
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
  });
}

const _matCache = new Map();
/** Memoized so every racer/prop of the same thickness+color shares one material. */
export function getOutlineMaterial(thickness = 0.012, color = 0x14161d, maxDist = 45) {
  const key = thickness + ':' + color + ':' + maxDist;
  let mat = _matCache.get(key);
  if (!mat) {
    mat = createOutlineMaterial(thickness, color, maxDist);
    _matCache.set(key, mat);
  }
  return mat;
}

/**
 * Adds inverted-hull outline siblings for every mesh under `root`, sharing
 * `material` (create one with createOutlineMaterial and reuse it across all
 * racers/props of the same visual weight). Returns the list of outline
 * meshes created, in case a caller wants to toggle/dispose them later.
 */
export function addOutline(root, material) {
  const made = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline || !o.geometry) return;
    // Reusing the visible mesh's own (smooth, shared-vertex) geometry would
    // extrude along averaged vertex normals - on genuinely low-poly faceted
    // art that direction isn't coplanar with any one facet, so the shell
    // pokes through the surface at every facet seam instead of just the
    // silhouette (a visible fishnet/moire, not a clean rim). Un-sharing the
    // vertices (toNonIndexed) and recomputing normals gives each triangle
    // its own flat face normal, so the shell extrudes uniformly per-facet.
    const flatGeo = o.geometry.toNonIndexed();
    flatGeo.computeVertexNormals();
    let shell;
    if (o.isSkinnedMesh) {
      shell = new THREE.SkinnedMesh(flatGeo, material);
      shell.bind(o.skeleton, o.bindMatrix);
    } else {
      shell = new THREE.Mesh(flatGeo, material);
    }
    shell.userData.isOutline = true;
    shell.castShadow = false;
    shell.receiveShadow = false;
    shell.renderOrder = o.renderOrder + 1;
    // Parented directly under the source mesh (identity local transform) so
    // its world matrix always matches `o`'s exactly - no transform copying,
    // and it works even before `o` itself has been added under a scene (the
    // fallback-geometry builders construct meshes before parenting them).
    o.add(shell);
    made.push(shell);
  });
  return made;
}
