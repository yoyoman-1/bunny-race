// Draw calls, triangle count and frame time - the environment overhaul added
// a lot of geometry, and this has to stay playable on a phone.
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result?.result?.value;
for (let i = 0; i < 60; i++) { await sleep(500); if (await ev('!!(window.__game&&window.__game.player)')) break; }
await ev(`(() => { const k=(t)=>window.dispatchEvent(new KeyboardEvent(t,{code:'Space',key:' '}));
  k('keydown'); setTimeout(()=>k('keyup'),700);
  window.__auto = setInterval(() => { const h = window.__game.player.getHud();
    if (h.graceOpen) { k('keydown'); k('keyup'); } }, 16); return 1; })()`);
await sleep(4000);
const out = await ev(`new Promise((res) => {
  const r = window.__game.renderer;
  const times = []; let last = performance.now(); let n = 0;
  const tick = () => {
    const now = performance.now(); times.push(now - last); last = now; n++;
    if (n < 180) return requestAnimationFrame(tick);
    times.sort((a,b)=>a-b);
    res({ calls: r.info.render.calls, tris: r.info.render.triangles,
          geometries: r.info.memory.geometries, textures: r.info.memory.textures,
          medianMs: +times[Math.floor(times.length/2)].toFixed(2),
          p95Ms: +times[Math.floor(times.length*0.95)].toFixed(2) });
  };
  requestAnimationFrame(tick);
})`);
const gpu = await ev(`(() => { const gl = window.__game.renderer.getContext();
  const d = gl.getExtension('WEBGL_debug_renderer_info');
  return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })()`);
console.log('GPU:', gpu);
console.log(JSON.stringify(out, null, 2));
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
