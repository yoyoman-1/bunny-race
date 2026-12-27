// Track: a closed loop centerline (CatmullRom curve) with a fixed half
// width. Positions on the track are addressed as (progress, lateral):
//   progress - arc-length distance along the centerline (wraps via modulo)
//   lateral  - signed offset from centerline, 0 = middle, +/- = toward edges
// This lets player.js and (later) AI share the exact same "where am I"
// math, and lets us detect grass (off-track) with a simple |lateral| test.

import * as THREE from 'three';
import { toonify } from './toon.js?v=23';

const HALF_WIDTH = 5.5; // track is 11 units wide
const MAX_LATERAL = HALF_WIDTH * 1.8; // clamp so steering can't run off forever

export function createTrack(scene) {
  // Simple stadium-ish oval loop, control points in the XZ plane.
  const pts = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(20, 0, -10),
    new THREE.Vector3(32, 0, 0),
    new THREE.Vector3(32, 0, 40),
    new THREE.Vector3(20, 0, 55),
    new THREE.Vector3(0, 0, 60),
    new THREE.Vector3(-20, 0, 55),
    new THREE.Vector3(-32, 0, 40),
    new THREE.Vector3(-32, 0, 0),
    new THREE.Vector3(-20, 0, -10),
  ];
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);

  const SAMPLES = 240;
  const sampleLen = new Float32Array(SAMPLES + 1); // cumulative arc length
  const samplePos = [];
  const sampleTan = [];
  let acc = 0;
  let prev = curve.getPointAt(0);
  samplePos.push(prev.clone());
  sampleTan.push(curve.getTangentAt(0).normalize());
  sampleLen[0] = 0;
  for (let i = 1; i <= SAMPLES; i++) {
    const u = i / SAMPLES;
    const p = curve.getPointAt(u);
    acc += p.distanceTo(prev);
    sampleLen[i] = acc;
    samplePos.push(p.clone());
    sampleTan.push(curve.getTangentAt(u).normalize());
    prev = p;
  }
  const totalLength = acc;

  // --- visuals: a flat ribbon mesh for the track surface + a big grass plane ---
  // The ground used to be a flat 400x400 plane of one green. world.js now
  // builds rolling, vertex-colored terrain in its place (and must stay flat
  // wherever the track runs - it reads this track's centerline to do that).

  // The road is built with COLS columns across its width rather than just the
  // two edge vertices: one flat quad strip can only ever be one flat colour,
  // which is what left the surface reading as a sheet of plastic. With
  // columns we can darken the shoulders, lighten a worn racing line down the
  // middle and vary the tone along the length, all in vertex colours.
  const COLS = 7;
  const ribbonVerts = new Float32Array((SAMPLES + 1) * COLS * 3);
  const ribbonUVs = new Float32Array((SAMPLES + 1) * COLS * 2);
  const ribbonColors = new Float32Array((SAMPLES + 1) * COLS * 3);
  const ROAD_BASE = new THREE.Color(0xb4703c);
  const ROAD_EDGE = new THREE.Color(0x8d5530);   // dustier, shaded shoulder
  const ROAD_LINE = new THREE.Color(0xc98b55);   // worn centre line
  const _rc = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);

  // Red/white curb strips straddling each track edge - the single strongest
  // "this is a race track, not a field" visual cue. Built as two thin vertex
  // -colored ribbons that hug the same HALF_WIDTH boundary isOnTrack() uses,
  // so the stripe always lines up with the real on/off-track line.
  const STRIPE_LEN = 3.0;
  const CURB_HALF = 0.42;
  const CURB_Y = 0.016; // a hair above the road surface to avoid z-fighting
  const RED = [0.82, 0.12, 0.1];
  const WHITE = [0.93, 0.93, 0.9];
  const curbLVerts = new Float32Array((SAMPLES + 1) * 2 * 3);
  const curbLColors = new Float32Array((SAMPLES + 1) * 2 * 3);
  const curbRVerts = new Float32Array((SAMPLES + 1) * 2 * 3);
  const curbRColors = new Float32Array((SAMPLES + 1) * 2 * 3);

  for (let i = 0; i <= SAMPLES; i++) {
    const p = samplePos[i];
    const t = sampleTan[i];
    const side = new THREE.Vector3().crossVectors(up, t).normalize();
    const left = p.clone().addScaledVector(side, HALF_WIDTH);
    const right = p.clone().addScaledVector(side, -HALF_WIDTH);
    const v = sampleLen[i] / 6;
    // Two sine bands at incommensurate wavelengths: cheap, seamless on a
    // closed loop, and enough to break up the flat tone without a texture.
    const along = Math.sin(sampleLen[i] * 0.11) * 0.5 + Math.sin(sampleLen[i] * 0.037 + 1.7) * 0.5;
    for (let c = 0; c < COLS; c++) {
      const f = c / (COLS - 1);            // 0 = left edge, 1 = right edge
      const across = f * 2 - 1;            // -1..1
      const pt = left.clone().lerp(right, f);
      const vi3 = (i * COLS + c) * 3;
      ribbonVerts[vi3] = pt.x; ribbonVerts[vi3 + 1] = 0.01; ribbonVerts[vi3 + 2] = pt.z;
      const ui2 = (i * COLS + c) * 2;
      ribbonUVs[ui2] = f; ribbonUVs[ui2 + 1] = v;

      const edge = Math.pow(Math.abs(across), 2.2);        // 0 centre -> 1 edge
      const line = Math.exp(-(across * across) / 0.12);    // narrow centre band
      _rc.copy(ROAD_BASE).lerp(ROAD_EDGE, edge * 0.85).lerp(ROAD_LINE, line * 0.4);
      const tone = 1 + along * 0.05 * (1 - line);
      ribbonColors[vi3] = _rc.r * tone;
      ribbonColors[vi3 + 1] = _rc.g * tone;
      ribbonColors[vi3 + 2] = _rc.b * tone;
    }
    const vi = i * 2 * 3;

    const stripe = Math.floor(sampleLen[i] / STRIPE_LEN) % 2 === 0 ? RED : WHITE;
    const lIn = p.clone().addScaledVector(side, HALF_WIDTH - CURB_HALF);
    const lOut = p.clone().addScaledVector(side, HALF_WIDTH + CURB_HALF);
    curbLVerts[vi] = lIn.x; curbLVerts[vi + 1] = CURB_Y; curbLVerts[vi + 2] = lIn.z;
    curbLVerts[vi + 3] = lOut.x; curbLVerts[vi + 4] = CURB_Y; curbLVerts[vi + 5] = lOut.z;
    curbLColors.set(stripe, vi); curbLColors.set(stripe, vi + 3);
    const rIn = p.clone().addScaledVector(side, -(HALF_WIDTH - CURB_HALF));
    const rOut = p.clone().addScaledVector(side, -(HALF_WIDTH + CURB_HALF));
    curbRVerts[vi] = rIn.x; curbRVerts[vi + 1] = CURB_Y; curbRVerts[vi + 2] = rIn.z;
    curbRVerts[vi + 3] = rOut.x; curbRVerts[vi + 4] = CURB_Y; curbRVerts[vi + 5] = rOut.z;
    curbRColors.set(stripe, vi); curbRColors.set(stripe, vi + 3);
  }
  // Two index buffers now: the curbs are still 2-wide strips, the road is
  // COLS-wide, so they can no longer share one.
  const indices = [];
  for (let i = 0; i < SAMPLES; i++) {
    const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
    indices.push(a, b, c, b, d, c);
  }
  const roadIndices = [];
  for (let i = 0; i < SAMPLES; i++) {
    for (let c = 0; c < COLS - 1; c++) {
      const a = i * COLS + c, b = a + 1;
      const d = (i + 1) * COLS + c, e = d + 1;
      roadIndices.push(a, b, d, b, e, d);
    }
  }
  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.BufferAttribute(ribbonVerts, 3));
  ribbonGeo.setAttribute('uv', new THREE.BufferAttribute(ribbonUVs, 2));
  ribbonGeo.setAttribute('color', new THREE.BufferAttribute(ribbonColors, 3));
  ribbonGeo.setIndex(roadIndices);
  ribbonGeo.computeVertexNormals();
  const ribbonMesh = new THREE.Mesh(
    ribbonGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  );
  scene.add(ribbonMesh);
  toonify(ribbonMesh, { receiveShadow: true });

  // The two curbs are mirror images, so walking inner->outer traces opposite
  // directions in world space and one of them comes out wound clockwise -
  // backface-culled, and normals pointing into the ground. The left curb was
  // invisible for exactly this reason, leaving the track dressed on one side
  // only. Reverse the winding for that one instead of going DoubleSide,
  // which would light it from underneath.
  const indicesFlipped = [];
  for (let i = 0; i < indices.length; i += 3) {
    indicesFlipped.push(indices[i + 2], indices[i + 1], indices[i]);
  }
  function buildCurb(verts, colors, flip) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(flip ? indicesFlipped : indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    scene.add(mesh);
    toonify(mesh, { receiveShadow: false });
    return mesh;
  }
  buildCurb(curbLVerts, curbLColors, true);
  buildCurb(curbRVerts, curbRColors, false);

  function wrapProgress(p) {
    let m = p % totalLength;
    if (m < 0) m += totalLength;
    return m;
  }

  // --- signed curvature, so the inside line is genuinely shorter ---
  //
  // Progress is measured along the centerline, so without this a racer on the
  // inside of a bend covers exactly as much "progress" per second as one
  // running wide. That left steering with no purpose at all beyond the seven
  // items on the lap: no racing line, no reward for cutting a corner.
  //
  // kappa[i] = (dT/ds) . side, i.e. positive where the curve bends toward the
  // +side direction. A racer at lateral L then travels a real arc length of
  // ds * (1 - L*kappa) per ds of centerline, so to cover v*dt of real ground
  // its centerline progress must advance by v*dt / (1 - L*kappa).
  const curvature = new Float32Array(SAMPLES + 1);
  {
    const _s = new THREE.Vector3(), _dT = new THREE.Vector3();
    for (let i = 0; i <= SAMPLES; i++) {
      const iNext = (i + 1) % SAMPLES;
      const ds = Math.max(1e-5, (sampleLen[Math.min(i + 1, SAMPLES)] - sampleLen[i]) ||
        (totalLength / SAMPLES));
      _dT.copy(sampleTan[iNext]).sub(sampleTan[i]).divideScalar(ds);
      _s.crossVectors(up, sampleTan[i]).normalize();
      curvature[i] = _dT.dot(_s);
    }
    // One pass of smoothing: raw per-sample differences of an interpolated
    // spline are noisy, and noise here would make the speed gain flicker.
    const sm = Float32Array.from(curvature);
    for (let i = 0; i <= SAMPLES; i++) {
      const a = curvature[(i - 1 + SAMPLES) % SAMPLES];
      const b = curvature[i];
      const c = curvature[(i + 1) % SAMPLES];
      sm[i] = (a + 2 * b + c) / 4;
    }
    curvature.set(sm);
  }

  function curvatureAt(progress) {
    const { i } = sampleIndexFor(progress);
    return curvature[i];
  }

  /**
   * Progress-per-real-distance multiplier at this point on the track.
   * > 1 on the inside of a bend, < 1 on the outside, 1 on the straights.
   */
  // Clamped on purpose: 1/(1 - L*k) is unbounded as a corner tightens, and an
  // uncapped version would hand out huge speed on the sharpest bend. 1.40 is
  // close enough to track the true geometry across most of the lap (measured:
  // under 3% error out to +/-3 units) while staying finite at the apex.
  const MAX_LINE_GAIN = 1.40;
  const MIN_LINE_GAIN = 0.75;
  function lineGain(progress, lateral) {
    const k = curvatureAt(progress);
    const denom = 1 - lateral * k;
    if (denom <= 0.1) return MAX_LINE_GAIN;
    return Math.min(MAX_LINE_GAIN, Math.max(MIN_LINE_GAIN, 1 / denom));
  }

  // Binary-search-free linear scan is fine: SAMPLES is small (240) and this
  // runs once per moving entity per frame, well within a 60fps budget.
  function sampleIndexFor(p) {
    const wrapped = wrapProgress(p);
    let i = 0;
    while (i < SAMPLES && sampleLen[i + 1] < wrapped) i++;
    return { i, wrapped };
  }

  /**
   * Returns world-space { position, tangent, normalMatrix-ready side }
   * for a given arc-length progress and lateral offset.
   */
  const _tmpA = new THREE.Vector3();
  function getFrame(progress, lateral, outPos, outTan) {
    const { i, wrapped } = sampleIndexFor(progress);
    const segStart = sampleLen[i];
    const segEnd = sampleLen[Math.min(i + 1, SAMPLES)];
    const segLen = Math.max(segEnd - segStart, 1e-5);
    const t = (wrapped - segStart) / segLen;
    const p0 = samplePos[i];
    const p1 = samplePos[Math.min(i + 1, SAMPLES)];
    outPos.lerpVectors(p0, p1, t);
    const tan0 = sampleTan[i];
    const tan1 = sampleTan[Math.min(i + 1, SAMPLES)];
    outTan.copy(tan0).lerp(tan1, t).normalize();
    const side = _tmpA.crossVectors(up, outTan).normalize();
    outPos.addScaledVector(side, lateral);
    return outPos;
  }

  function isOnTrack(lateral) {
    return Math.abs(lateral) <= HALF_WIDTH;
  }

  function clampLateral(lateral) {
    return Math.max(-MAX_LATERAL, Math.min(MAX_LATERAL, lateral));
  }

  return {
    totalLength,
    halfWidth: HALF_WIDTH,
    maxLateral: MAX_LATERAL,
    wrapProgress,
    getFrame,
    isOnTrack,
    clampLateral,
    curvatureAt,
    lineGain,
  };
}
