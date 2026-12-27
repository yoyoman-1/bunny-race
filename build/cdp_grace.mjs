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
// Launch one hop, then freeze the clock the moment the window opens by
// pausing the page's rAF via a debugger break - simplest reliable way to
// catch a 200ms state in a screenshot.
await ev(`(() => { const k=(t)=>window.dispatchEvent(new KeyboardEvent(t,{code:'Space',key:' '}));
  k('keydown'); setTimeout(()=>k('keyup'),600); return 1; })()`);
for (let i = 0; i < 400; i++) {
  const open = await ev('window.__game.player.getHud().graceOpen');
  if (open) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(new URL('./grace_window.png', import.meta.url), Buffer.from(r.result.data, 'base64'));
    console.log('captured grace frame at iteration', i);
    break;
  }
  if (i === 399) console.log('never caught the grace window');
}
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
