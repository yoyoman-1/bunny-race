// Pickup items: carrots (speed buff) and mud puddles (speed debuff), placed
// at fixed (progress, lateral) points so they sit on the track regardless
// of how its centerline curve is laid out. Uses props.glb meshes when that
// art is loaded; otherwise builds simple stand-in geometry - either way the
// gameplay (collision radius + buff application) is identical.
import * as THREE from 'three';
import { toonify } from './toon.js?v=26';
import { addOutline, getOutlineMaterial } from './outline.js?v=26';
import * as sfx from './audio.js?v=26';

const ITEM_RADIUS = 1.15;
const CARROT_BOOST_MUL = 1.6;
const CARROT_BOOST_MS = 2200;
const MUD_SLOW_MUL = 0.5;
const MUD_SLOW_MS = 1500;
const RESPAWN_MS = 4000;

function buildCarrotMesh() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.6, 8),
    new THREE.MeshStandardMaterial({ color: 0xff8a2b, roughness: 0.6 })
  );
  body.position.y = 0.3;
  body.rotation.x = Math.PI;
  group.add(body);
  const top = new THREE.Mesh(
    new THREE.ConeGeometry(0.12, 0.3, 6),
    new THREE.MeshStandardMaterial({ color: 0x3f8f3f, roughness: 0.9 })
  );
  top.position.y = 0.65;
  group.add(top);
  toonify(group, { castShadow: true });
  addOutline(group, getOutlineMaterial(0.0009, 0x14120c));
  return group;
}

function buildMudMesh() {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.75, 0.9, 0.08, 14),
    new THREE.MeshStandardMaterial({ color: 0x5a3f28, roughness: 1 })
  );
  mesh.position.y = 0.04;
  toonify(mesh, { castShadow: false, receiveShadow: true });
  addOutline(mesh, getOutlineMaterial(0.0009, 0x14120c));
  return mesh;
}

function findPropMesh(propsAsset, name) {
  if (!propsAsset || propsAsset.isFallback || !propsAsset.scene) return null;
  let found = null;
  propsAsset.scene.traverse((o) => { if (!found && o.name === name) found = o; });
  if (!found) return null;
  const clone = found.clone(true);
  clone.position.set(0, 0, 0);
  return clone;
}

const PLACEMENTS = [
  { type: 'carrot', frac: 0.08, lateral: -2.5 },
  { type: 'carrot', frac: 0.33, lateral: 2.8 },
  { type: 'carrot', frac: 0.58, lateral: -3 },
  { type: 'carrot', frac: 0.86, lateral: 0 },
  { type: 'mud', frac: 0.2, lateral: 1.5 },
  { type: 'mud', frac: 0.46, lateral: -1.8 },
  { type: 'mud', frac: 0.72, lateral: 2.2 },
];

export function createItems(scene, track, propsAsset) {
  const items = PLACEMENTS.map((p) => {
    const propName = p.type === 'carrot' ? 'Prop_Carrot' : 'Prop_MudPuddle';
    const realMesh = findPropMesh(propsAsset, propName);
    const mesh = realMesh || (p.type === 'carrot' ? buildCarrotMesh() : buildMudMesh());
    const worldPos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    track.getFrame(p.frac * track.totalLength, p.lateral, worldPos, tan);
    mesh.position.copy(worldPos);
    scene.add(mesh);
    // Fallback geometry already got its outline baked in at build time;
    // real .glb prop clones need it added now that they're in the scene
    // graph (the inverted-hull shell is parented as a sibling of each mesh).
    if (realMesh) addOutline(mesh, getOutlineMaterial(0.0009, 0x14120c));
    return { type: p.type, mesh, worldPos, active: true, respawnTimer: 0 };
  });

  function update(dt, racers) {
    for (const item of items) {
      if (!item.active) {
        item.respawnTimer += dt * 1000;
        if (item.respawnTimer >= RESPAWN_MS) {
          item.active = true;
          item.mesh.visible = true;
        }
        continue;
      }
      item.mesh.rotation.y += dt * (item.type === 'carrot' ? 1.4 : 0.2);
      for (const r of racers) {
        if (r.group.position.distanceTo(item.worldPos) < ITEM_RADIUS) {
          if (item.type === 'carrot') r.applyBuff(CARROT_BOOST_MUL, CARROT_BOOST_MS);
          else r.applyBuff(MUD_SLOW_MUL, MUD_SLOW_MS);
          if (r.isPlayer) (item.type === 'carrot' ? sfx.sfxCarrot : sfx.sfxMud)();
          item.active = false;
          item.mesh.visible = false;
          item.respawnTimer = 0;
          break;
        }
      }
    }
  }

  return { update, items };
}
