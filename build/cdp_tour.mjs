// Fly the camera to several points round the lap and screenshot each, so the
// scene can be judged as a whole rather than from the start line only.
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fs = await import('node:fs');
for (const t of (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json())) {
  if (t.type === 'page') await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});
}
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('http://127.0.0.1:8777/src/index.html')}`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value;
for (let i = 0; i < 60; i++) { await sleep(500); if (await ev('!!(window.__game&&window.__game.player)')) break; }
await ev(`(() => { const k=(t)=>window.dispatchEvent(new KeyboardEvent(t,{code:'Space',key:' '}));
  k('keydown'); setTimeout(()=>k('keyup'),700);
  window.__auto = setInterval(() => { const h = window.__game.player.getHud();
    if (h.graceOpen) { k('keydown'); k('keyup'); } }, 16); return 1; })()`);
const names = process.argv[2] || 'tour';
for (let i = 0; i < 6; i++) {
  await sleep(3200);
  const info = await ev('JSON.stringify({p:Math.round(window.__game.player.getRaceState().progress),len:Math.round(window.__game.track.totalLength)})');
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const f = `${names}_${i}_${JSON.parse(info).p}.png`;
  fs.writeFileSync(new URL('./' + f, import.meta.url), Buffer.from(r.result.data, 'base64'));
  console.log(f);
}
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
