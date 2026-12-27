// Portrait-phone verification against whatever URL is given: real touch
// events, device metrics and a screenshot, because the desktop layout path
// and the 9:16 mobile path are different branches in layoutStage().
const PORT = process.env.CDP_PORT || 9333;
const URL_ = process.argv[2] || 'http://127.0.0.1:8777/src/index.html';
const W = Number(process.argv[3] || 390), H = Number(process.argv[4] || 844);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fs = await import('node:fs');
for (const t of (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json())) {
  if (t.type === 'page') await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});
}
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(URL_)}`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pending = new Map(); const evts = [];
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } else if (msg.method) evts.push(msg); };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', {
  width: W, height: H, deviceScaleFactor: 3, mobile: true,
});
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
await send('Page.reload');
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};
const results = [];
const check = (n, p, d = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  -- ' + d : ''}`); };

for (let i = 0; i < 120; i++) { await sleep(500); if (await ev('!!(window.__game&&window.__game.player)')) break; }
check(`boots at ${W}x${H}`, !!(await ev('!!(window.__game&&window.__game.player)')));

check('reports itself as a touch device',
  await ev(`('ontouchstart' in window) || navigator.maxTouchPoints > 0`));
check('control hint shows the touch wording',
  (await ev(`document.getElementById('controlHint').textContent`)).includes('長按'),
  await ev(`document.getElementById('controlHint').textContent`));

const canvas = await ev(`(() => { const c = document.querySelector('canvas');
  const r = c.getBoundingClientRect();
  return JSON.stringify({ w: Math.round(r.width), h: Math.round(r.height),
    left: Math.round(r.left), top: Math.round(r.top) }); })()`);
const cv = JSON.parse(canvas);
check('canvas fills the phone screen', cv.w >= W - 2 && cv.h >= H - 2,
  `${cv.w}x${cv.h} at (${cv.left},${cv.top}), viewport ${W}x${H}`);

// Nothing may overflow horizontally - that is what makes a page pan on a phone.
const overflow = await ev(`document.documentElement.scrollWidth - window.innerWidth`);
check('no horizontal overflow', overflow <= 0, `${overflow}px`);

// Real touch: press to charge, release to hop.
const touch = async (type, x, y) => send('Input.dispatchTouchEvent', {
  type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
});
await touch('touchStart', W / 2, H * 0.7);
await sleep(600);
const charging = await ev(`window.__game.player.getHud().state`);
check('touch-and-hold charges', charging === 'charging', `state=${charging}`);
await touch('touchEnd', W / 2, H * 0.7);
await sleep(400);
const afterRelease = await ev(`window.__game.player.getHud().state`);
check('release launches the hop', afterRelease === 'air' || afterRelease === 'grace',
  `state=${afterRelease}`);

// A straight tap must not steer - the original bug, re-checked for touch.
// Assert on the steer AXIS, not on lateral position: racers now shove each
// other sideways when they overlap, so a drifting lateral during a tap test
// can be a neighbour rather than the input, and the first version of this
// check failed on exactly that.
let maxAxis = 0;
for (let i = 0; i < 8; i++) {
  await touch('touchStart', W * 0.12, H * 0.8);
  await sleep(70);
  maxAxis = Math.max(maxAxis, Math.abs(await ev(`window.__game.player.getHud().steerAxis`)));
  await touch('touchEnd', W * 0.12, H * 0.8);
  await sleep(150);
  maxAxis = Math.max(maxAxis, Math.abs(await ev(`window.__game.player.getHud().steerAxis`)));
}
check('tapping the left edge produces no steer input', maxAxis < 0.05,
  `peak |steerAxis| = ${maxAxis.toFixed(3)}`);

// A real drag still has to steer, or the fix would have broken touch control.
await touch('touchStart', W * 0.5, H * 0.8);
await sleep(60);
for (const x of [0.58, 0.70, 0.85]) { await touch('touchMove', W * x, H * 0.8); await sleep(70); }
const dragAxis = await ev(`window.__game.player.getHud().steerAxis`);
await touch('touchEnd', W * 0.85, H * 0.8);
check('dragging still steers', Math.abs(dragAxis) > 0.3, `steerAxis = ${dragAxis.toFixed(3)}`);

await sleep(2500);
const shot = await send('Page.captureScreenshot', { format: 'png' });
const name = `mobile_${W}x${H}.png`;
fs.writeFileSync(new URL('./' + name, import.meta.url), Buffer.from(shot.result.data, 'base64'));
console.log('screenshot:', name);

const errs = evts.filter((e) => e.method === 'Runtime.exceptionThrown' ||
  (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
check('no console errors', errs.length === 0,
  errs.map((e) => (e.params.entry?.text || '') + ' ' + (e.params.entry?.url || '')).join(' | ').slice(0, 300));

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
process.exit(results.every(Boolean) ? 0 : 1);
