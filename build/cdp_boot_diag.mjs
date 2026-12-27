const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('http://127.0.0.1:8777/src/index.html')}`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const evts = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { const { res } = pending.get(msg.id); pending.delete(msg.id); res(msg.result); }
  else if (msg.method) evts.push(msg);
};
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, { res: r })); };
await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
for (let i = 0; i < 40; i++) {
  await sleep(500);
  const r = await send('Runtime.evaluate', { expression: '!!(window.__game&&window.__game.player)', returnByValue: true });
  if (r.result.value) { console.log(`BOOTED after ~${(i + 1) * 0.5}s`); break; }
  if (i === 39) console.log('NEVER BOOTED');
}
console.log('--- failed/blocked requests ---');
for (const e of evts) {
  if (e.method === 'Network.loadingFailed') console.log('FAILED', JSON.stringify(e.params).slice(0, 300));
  if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) console.log('HTTP', e.params.response.status, e.params.response.url.slice(0, 120));
}
console.log('--- console errors ---');
for (const e of evts) {
  if (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') console.log(e.params.entry.text.slice(0, 200), e.params.entry.url?.slice(0, 120) || '');
  if (e.method === 'Runtime.exceptionThrown') console.log('EXC', (e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text).slice(0, 300));
}
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
