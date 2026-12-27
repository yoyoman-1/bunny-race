const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('http://127.0.0.1:8777/src/index.html')}`, { method: 'PUT' })).json();
console.log('created target:', page.id, page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
await send('Runtime.enable');
for (const t of [1, 3, 6, 10, 15]) {
  await sleep(t * 1000 - (t === 1 ? 0 : 0));
  const r = await send('Runtime.evaluate', { expression: `JSON.stringify({url:location.href,ready:document.readyState,hasGame:!!window.__game,body:document.body?document.body.children.length:-1,loaderText:(document.getElementById('loader')||{}).textContent})`, returnByValue: true });
  console.log(`t+${t}s`, r.result?.result?.value || JSON.stringify(r).slice(0, 200));
}
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
