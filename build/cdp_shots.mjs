// Capture the timing ring at several points in one hop so the cue can be
// judged visually, not just from numbers.
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fs = await import('node:fs');
for (const t of (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json())) {
  if (t.type === 'page') await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});
}
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('http://127.0.0.1:8777/src/index.html')}`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value;
for (let i = 0; i < 60; i++) { await sleep(500); if (await ev('!!(window.__game&&window.__game.player)')) break; }
// Keep the rabbit hopping so the ring is live, then sample the approach.
await ev(`(() => { const k=(t)=>window.dispatchEvent(new KeyboardEvent(t,{code:'Space',key:' '}));
  k('keydown'); setTimeout(()=>k('keyup'),600);
  window.__auto = setInterval(() => { const h = window.__game.player.getHud();
    if (h.graceOpen) { k('keydown'); k('keyup'); } }, 16); return 1; })()`);
await sleep(2500);
const shots = [];
for (let i = 0; i < 14; i++) {
  const h = await ev('JSON.stringify(window.__game.player.getHud())');
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const hud = JSON.parse(h);
  const name = `cue_${String(i).padStart(2, '0')}_a${hud.landApproach.toFixed(2)}_${hud.graceOpen ? 'GRACE' : hud.state}_t${hud.tier}.png`;
  fs.writeFileSync(new URL('./' + name, import.meta.url), Buffer.from(r.result.data, 'base64'));
  shots.push(name);
  await sleep(55);
}
console.log(shots.join('\n'));
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
