const fs = require('fs');

const filePath = process.argv[2] || 'assets/rabbit.glb';
const buf = fs.readFileSync(filePath);

// GLB header: magic(4) + version(4) + length(4)
const magic = buf.readUInt32LE(0);
const version = buf.readUInt32LE(4);
const totalLength = buf.readUInt32LE(8);
if (magic !== 0x46546c67) throw new Error('Not a valid GLB (bad magic)');

// First chunk must be JSON
let offset = 12;
const chunk0Length = buf.readUInt32LE(offset);
const chunk0Type = buf.readUInt32LE(offset + 4);
if (chunk0Type !== 0x4e4f534a) throw new Error('First chunk is not JSON');
const jsonBytes = buf.slice(offset + 8, offset + 8 + chunk0Length);
const json = JSON.parse(jsonBytes.toString('utf8'));

offset += 8 + chunk0Length;
let binLength = 0;
if (offset < buf.length) {
  const chunk1Length = buf.readUInt32LE(offset);
  const chunk1Type = buf.readUInt32LE(offset + 4);
  if (chunk1Type === 0x004e4942) binLength = chunk1Length;
}

console.log('--- GLB container ---');
console.log('version:', version, 'totalLength:', totalLength, 'fileSize:', buf.length);
console.log('JSON chunk bytes:', chunk0Length, 'BIN chunk bytes:', binLength);

console.log('\n--- asset ---');
console.log(json.asset);

console.log('\n--- meshes ---');
(json.meshes || []).forEach((m, i) => {
  const primCount = m.primitives.length;
  console.log(`mesh[${i}] name=${m.name} primitives=${primCount}`);
});

// tally triangle count across all primitives using accessor counts
let totalTris = 0;
(json.meshes || []).forEach((m) => {
  m.primitives.forEach((p) => {
    const mode = p.mode === undefined ? 4 : p.mode; // 4 = TRIANGLES
    const accIdx = p.indices !== undefined ? p.indices : p.attributes.POSITION;
    const acc = json.accessors[accIdx];
    const count = p.indices !== undefined ? acc.count : acc.count;
    if (mode === 4) {
      totalTris += p.indices !== undefined ? count / 3 : count / 3;
    }
  });
});
console.log('Estimated total triangles (sum over primitives):', totalTris);

console.log('\n--- skins / armature ---');
console.log('skins:', (json.skins || []).length);
if (json.skins) {
  json.skins.forEach((s, i) => console.log(`skin[${i}] joints=${s.joints.length}`));
}
console.log('nodes with names (bones etc):', (json.nodes || []).map(n => n.name));

console.log('\n--- animations ---');
const anims = json.animations || [];
console.log('animation count:', anims.length);
anims.forEach((a, i) => {
  // compute duration from max input accessor time
  let maxTime = 0;
  a.samplers.forEach((s) => {
    const acc = json.accessors[s.input];
    if (acc.max && acc.max[0] > maxTime) maxTime = acc.max[0];
  });
  console.log(`animation[${i}] name="${a.name}" channels=${a.channels.length} samplers=${a.samplers.length} duration=${maxTime.toFixed(3)}s`);
});

console.log('\n--- materials ---');
(json.materials || []).forEach((m, i) => {
  console.log(`material[${i}] name=${m.name} baseColor=${JSON.stringify(m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor)}`);
});

console.log('\n--- images / textures ---');
console.log('images:', (json.images || []).length, 'textures:', (json.textures || []).length);

// final checks
const requiredAnims = ['Idle', 'Charge', 'Hop'];
const names = anims.map(a => a.name);
const missing = requiredAnims.filter(n => !names.includes(n));
console.log('\n--- CHECKS ---');
console.log('required animations present:', missing.length === 0 ? 'PASS' : `FAIL missing ${missing}`);
console.log('has meshes:', (json.meshes || []).length > 0 ? 'PASS' : 'FAIL');
console.log('has skin:', (json.skins || []).length > 0 ? 'PASS' : 'FAIL');
console.log('tri count <= 3000:', totalTris <= 3000 ? `PASS (${totalTris})` : `FAIL (${totalTris})`);
console.log('file size <= 500KB:', buf.length <= 500 * 1024 ? `PASS (${(buf.length/1024).toFixed(1)}KB)` : `FAIL (${(buf.length/1024).toFixed(1)}KB)`);
console.log('no external images:', (json.images || []).length === 0 ? 'PASS' : `FAIL (${json.images.length} images)`);
