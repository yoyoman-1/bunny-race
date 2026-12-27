// Everything outside the track: rolling terrain, a distant hill ring, tree
// lines, grass tufts and drifting clouds.
//
// Why this file exists: the scene used to be one flat 400x400 green plane
// under a gradient dome, with FogExp2 at density 0.024 on top. That fog is
// ~76% opaque by 50 units and essentially total by 100, so every piece of
// set dressing was erased before it could be seen and the horizon became a
// flat white band. Turning the fog down only helps if there is something out
// there to look at - hence this.
//
// All geometry is generated here (no downloaded models), merged per material
// so the whole environment costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonify } from './toon.js?v=26';
import { addOutline, getOutlineMaterial } from './outline.js?v=26';

// --- deterministic noise, so the world is identical every load ---
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise from a hashed lattice - enough for gentle hills. */
function makeNoise2D(seed) {
  const rand = mulberry32(seed);
  const SIZE = 256;
  const perm = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < perm.length; i++) perm[i] = rand();
  const at = (xi, yi) => perm[((yi & 255) * SIZE + (xi & 255))];
  const fade = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}

const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function createWorld(scene, track) {
  const rand = mulberry32(1337);
  const noise = makeNoise2D(99);
  const noise2 = makeNoise2D(4242);

  // Coarse centerline samples: terrain must stay dead flat anywhere the
  // rabbit can actually reach, or hops would clip through risen ground.
  const CENTER_SAMPLES = 72;
  const centers = [];
  const _p = new THREE.Vector3(), _t = new THREE.Vector3();
  for (let i = 0; i < CENTER_SAMPLES; i++) {
    track.getFrame((i / CENTER_SAMPLES) * track.totalLength, 0, _p, _t);
    centers.push([_p.x, _p.z]);
  }
  /** Distance from the track centerline on the XZ plane. */
  function distToTrack(x, z) {
    let best = Infinity;
    for (let i = 0; i < centers.length; i++) {
      const dx = x - centers[i][0], dz = z - centers[i][1];
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  const FLAT_RADIUS = 26;   // fully flat: track plus generous run-off
  const HILL_RADIUS = 90;   // full hill height beyond here

  function terrainHeight(x, z) {
    const ramp = smoothstep(FLAT_RADIUS, HILL_RADIUS, distToTrack(x, z));
    if (ramp <= 0) return 0;
    const broad = noise(x * 0.012, z * 0.012) - 0.5;
    const detail = noise2(x * 0.045, z * 0.045) - 0.5;
    return ramp * (broad * 22 + detail * 4.5);
  }

  // ---------------- terrain ----------------
  // 150 segments cost 45k triangles on their own - over a third of the whole
  // scene - for hills this broad. 110 looks identical and saves ~20k.
  const SIZE = 720, SEG = 110;
  const groundGeo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  groundGeo.rotateX(-Math.PI / 2);
  const gpos = groundGeo.attributes.position;
  const gcol = new Float32Array(gpos.count * 3);
  const cLow = new THREE.Color(0x4fb84f);   // valley green
  const cHigh = new THREE.Color(0x7fd46a);  // sunlit rise
  const cDry = new THREE.Color(0xa8c86a);   // dry patch
  const tmp = new THREE.Color();
  for (let i = 0; i < gpos.count; i++) {
    const x = gpos.getX(i), z = gpos.getZ(i);
    const h = terrainHeight(x, z);
    gpos.setY(i, h);
    // Two-axis color variation: height picks the green, a second noise field
    // scatters dry patches, so the ground is never one flat slab of color.
    const t = smoothstep(-6, 10, h);
    tmp.copy(cLow).lerp(cHigh, t);
    const dry = smoothstep(0.42, 0.8, noise2(x * 0.02 + 11, z * 0.02 + 7));
    tmp.lerp(cDry, dry * 0.8);
    // A second, finer field keeps the big flat apron around the track from
    // reading as one slab of green at close range.
    const mottle = noise(x * 0.09 + 31, z * 0.09 + 5) - 0.5;
    tmp.offsetHSL(0, 0, mottle * 0.07);
    gcol[i * 3] = tmp.r; gcol[i * 3 + 1] = tmp.g; gcol[i * 3 + 2] = tmp.b;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
  groundGeo.computeVertexNormals();
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1,
  }));
  ground.position.y = -0.02;
  ground.name = 'terrain';
  scene.add(ground);
  toonify(ground, { receiveShadow: true });

  // ---------------- distant hill ring ----------------
  // Sits past the terrain edge purely as silhouette: the eye needs something
  // on the horizon or the world reads as a tabletop.
  const hillGeos = [];
  const HILLS = 30;
  for (let i = 0; i < HILLS; i++) {
    const a = (i / HILLS) * Math.PI * 2 + rand() * 0.12;
    const dist = 250 + rand() * 90;
    const r = 55 + rand() * 60;
    const h = 30 + rand() * 46;
    const g = new THREE.SphereGeometry(1, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.5);
    g.scale(r, h, r * (0.7 + rand() * 0.5));
    g.translate(Math.cos(a) * dist, -4, Math.sin(a) * dist + 25);
    hillGeos.push(g);
  }
  const hills = new THREE.Mesh(mergeGeometries(hillGeos),
    new THREE.MeshStandardMaterial({ color: 0x4a8f63, roughness: 1 }));
  hills.name = 'hills';
  scene.add(hills);
  toonify(hills, { castShadow: false, receiveShadow: false });

  // ---------------- trees ----------------
  function treeGeometries(x, y, z, scale, tint) {
    const trunkH = 2.0 * scale;
    const trunk = new THREE.CylinderGeometry(0.17 * scale, 0.26 * scale, trunkH, 7);
    trunk.translate(x, y + trunkH / 2, z);
    const tiers = [];
    const levels = 3;
    for (let i = 0; i < levels; i++) {
      const f = 1 - i * 0.26;
      const cone = new THREE.ConeGeometry(1.45 * scale * f, 2.1 * scale * f, 9);
      cone.translate(x, y + trunkH + 0.5 * scale + i * 1.15 * scale, z);
      // Per-tree tint so a forest is not one uniform block of green.
      const col = new Float32Array(cone.attributes.position.count * 3);
      for (let v = 0; v < cone.attributes.position.count; v++) {
        col[v * 3] = tint.r; col[v * 3 + 1] = tint.g; col[v * 3 + 2] = tint.b;
      }
      cone.setAttribute('color', new THREE.BufferAttribute(col, 3));
      tiers.push(cone);
    }
    return { trunk, tiers };
  }

  const trunkGeos = [], leafGeos = [];
  const leafPalette = [0x2f7d3f, 0x3b9450, 0x56a85c, 0x2a6b44, 0x6fb85a];
  let placed = 0, guard = 0;
  while (placed < 130 && guard < 4000) {
    guard++;
    const x = (rand() - 0.5) * 460;
    const z = (rand() - 0.5) * 460 + 25;
    const d = distToTrack(x, z);
    // Keep clear of the racing surface and its run-off, but cluster the rest
    // near the track where they actually read as scenery going past.
    if (d < 16) continue;
    if (d > 150) continue;
    if (rand() > smoothstep(16, 40, d) * 0.85 + 0.15) continue;
    const y = terrainHeight(x, z);
    const scale = 0.8 + rand() * 0.9;
    const tint = new THREE.Color(leafPalette[(rand() * leafPalette.length) | 0]);
    const { trunk, tiers } = treeGeometries(x, y, z, scale, tint);
    trunkGeos.push(trunk);
    leafGeos.push(...tiers);
    placed++;
  }
  const trunks = new THREE.Mesh(mergeGeometries(trunkGeos),
    new THREE.MeshStandardMaterial({ color: 0x6b4630, roughness: 1 }));
  const leaves = new THREE.Mesh(mergeGeometries(leafGeos),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  trunks.name = 'tree-trunks';
  leaves.name = 'tree-leaves';
  scene.add(trunks); scene.add(leaves);
  toonify(trunks, { castShadow: true, receiveShadow: true });
  toonify(leaves, { castShadow: true, receiveShadow: true });
  // Low cutoff (18) so only the nearest trees carry a visible line; the rest
  // read as clean colored silhouettes against the hills instead of scribbles.
  addOutline(trunks, getOutlineMaterial(0.02, 0x14161d, 18));
  addOutline(leaves, getOutlineMaterial(0.022, 0x14161d, 18));

  // ---------------- grass tufts near the track ----------------
  const tuftGeos = [];
  let tufts = 0; guard = 0;
  while (tufts < 420 && guard < 9000) {
    guard++;
    const x = (rand() - 0.5) * 190;
    const z = (rand() - 0.5) * 190 + 25;
    const d = distToTrack(x, z);
    if (d < track.halfWidth + 1.2 || d > 48) continue;
    const y = terrainHeight(x, z);
    const s = 0.5 + rand() * 0.6;
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.ConeGeometry(0.1 * s, 0.85 * s, 4);
      blade.rotateZ((rand() - 0.5) * 0.7);
      blade.translate(x + (rand() - 0.5) * 0.5, y + 0.4 * s, z + (rand() - 0.5) * 0.5);
      tuftGeos.push(blade);
    }
    tufts++;
  }
  const tuftMesh = new THREE.Mesh(mergeGeometries(tuftGeos),
    new THREE.MeshStandardMaterial({ color: 0x3f9e45, roughness: 1 }));
  tuftMesh.name = 'grass-tufts';
  scene.add(tuftMesh);
  toonify(tuftMesh, { castShadow: false, receiveShadow: true });

  // ---------------- clouds ----------------
  // Unfogged and parented to a group that follows the camera on XZ, so they
  // stay a backdrop rather than something the rabbit can out-run.
  const cloudGroup = new THREE.Group();
  cloudGroup.name = 'clouds';
  scene.add(cloudGroup);
  const cloudGeos = [];
  for (let i = 0; i < 16; i++) {
    const cx = (rand() - 0.5) * 420;
    const cz = (rand() - 0.5) * 420;
    const cy = 48 + rand() * 42;
    const puffs = 4 + ((rand() * 4) | 0);
    for (let p = 0; p < puffs; p++) {
      const r = 6 + rand() * 9;
      const g = new THREE.IcosahedronGeometry(r, 1);
      g.scale(1, 0.62, 1);
      g.translate(cx + (p - puffs / 2) * (r * 1.05), cy + (rand() - 0.5) * r * 0.5, cz + (rand() - 0.5) * r);
      cloudGeos.push(g);
    }
  }
  const clouds = new THREE.Mesh(mergeGeometries(cloudGeos), new THREE.MeshBasicMaterial({
    color: 0xffffff, fog: false, transparent: true, opacity: 0.95,
  }));
  clouds.renderOrder = -5;
  cloudGroup.add(clouds);

  let drift = 0;
  function update(dt, cameraPos) {
    drift += dt * 0.6;
    cloudGroup.position.set(cameraPos.x + Math.sin(drift * 0.05) * 6, 0, cameraPos.z);
  }

  return {
    update,
    terrainHeight,
    objects: { ground, hills, trunks, leaves, tuftMesh, clouds },
  };
}
