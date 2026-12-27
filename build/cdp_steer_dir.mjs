// Steering DIRECTION check, measured in screen space.
//
// Every earlier test only asserted that steering produced *some* input, never
// which way the rabbit actually went. Screen space is the right ground truth
// here: the player's "right" is wherever the rabbit moves on their display,
// not a sign in some internal lateral coordinate.
const PORT = process.env.CDP_PORT || 9333;
const URL_ = process.argv[2] || 'http://127.0.0.1:8777/src/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const t of (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json())) {
  if (t.type === 'page') await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});
}
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(URL_)}`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
await send('Runtime.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};
const results = [];
const check = (n, p, d = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  -- ' + d : ''}`); };
for (let i = 0; i < 90; i++) { await sleep(500); if (await ev('!!(window.__game&&window.__game.player)')) break; }

// Projecting the rabbit itself is useless here: the camera is a chase cam
// locked behind it, so the rabbit sits dead centre whatever its lateral
// position (measured: lateral 0 -> 7.2 moved screen X by 0.007).
//
// The unambiguous measure is its offset from the track centreline resolved
// along the CAMERA's right vector - positive means the player sees the
// rabbit sitting to the right of the centre of the road.
const screenX = `(() => {
  const g = window.__game, THREE = g.scene.constructor;
  const st = g.player.getRaceState();
  const c = new g.player.group.position.constructor();
  const t = new g.player.group.position.constructor();
  g.track.getFrame(st.progress, 0, c, t);
  const off = g.player.group.position.clone().sub(c);
  const right = new g.player.group.position.constructor();
  g.camera.matrixWorld.extractBasis(right, new g.player.group.position.constructor(), new g.player.group.position.constructor());
  return off.dot(right);
})()`;

// Keep hopping so the rabbit is airborne and steerable throughout.
await ev(`(() => { const k=(t)=>window.dispatchEvent(new KeyboardEvent(t,{code:'Space',key:' '}));
  k('keydown'); setTimeout(()=>k('keyup'),600);
  window.__auto = setInterval(() => { const h = window.__game.player.getHud();
    if (h.graceOpen) { k('keydown'); k('keyup'); } }, 16); return 1; })()`);
await sleep(2500);

async function measure(label, pressCode) {
  // Re-centre first so each run starts from the same place.
  await ev(`window.__game.player.nudgeLateral(-window.__game.player.getHud().lateral)`);
  await sleep(300);
  const before = await ev(screenX);
  const latBefore = await ev(`window.__game.player.getHud().lateral`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: pressCode, key: pressCode, windowsVirtualKeyCode: pressCode === 'ArrowRight' ? 39 : 37, nativeVirtualKeyCode: pressCode === 'ArrowRight' ? 39 : 37 });
  await sleep(700);
  const after = await ev(screenX);
  const latAfter = await ev(`window.__game.player.getHud().lateral`);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: pressCode, key: pressCode, windowsVirtualKeyCode: pressCode === 'ArrowRight' ? 39 : 37, nativeVirtualKeyCode: pressCode === 'ArrowRight' ? 39 : 37 });
  await sleep(400);
  console.log(`  ${label}: offset ${before.toFixed(2)} -> ${after.toFixed(2)}   lateral ${latBefore.toFixed(2)} -> ${latAfter.toFixed(2)}`);
  return after - before;
}

console.log('keyboard:');
const dRight = await measure('ArrowRight', 'ArrowRight');
const dLeft = await measure('ArrowLeft', 'ArrowLeft');
check('ArrowRight moves the rabbit RIGHT on screen', dRight > 0.5, `offset-to-camera-right delta ${dRight.toFixed(3)}`);
check('ArrowLeft moves the rabbit LEFT on screen', dLeft < -0.5, `offset-to-camera-right delta ${dLeft.toFixed(3)}`);

// Touch drag, which is how it is actually played on a phone.
console.log('touch drag:');
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
const touch = (type, x, y) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
await ev(`window.__game.player.nudgeLateral(-window.__game.player.getHud().lateral)`);
await sleep(300);
const tBefore = await ev(screenX);
await touch('touchStart', 640, 600);
for (const x of [700, 780, 880, 980]) { await touch('touchMove', x, 600); await sleep(90); }
await sleep(400);
const tAfter = await ev(screenX);
await touch('touchEnd', 980, 600);
console.log(`  drag right: offset ${tBefore.toFixed(2)} -> ${tAfter.toFixed(2)}`);
check('dragging a finger RIGHT moves the rabbit RIGHT', tAfter - tBefore > 0.5,
  `offset-to-camera-right delta ${(tAfter - tBefore).toFixed(3)}`);

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
process.exit(results.every(Boolean) ? 0 : 1);
