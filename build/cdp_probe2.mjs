const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('http://127.0.0.1:8777/src/index.html')}`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const evts = [];
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } else if (msg.method) evts.push(msg); };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Network.enable'); await send('Log.enable');
// Capture *all* unhandled rejections too - an await in boot() that rejects
// produces no console error unless something listens.
await send('Runtime.addBinding', { name: '__report' }).catch(() => {});
await sleep(8000);
const r = await send('Runtime.evaluate', { expression: `JSON.stringify({
  loader: document.getElementById('loadMsg') ? document.getElementById('loadMsg').textContent : 'no #loadMsg',
  ids: [...document.body.children].map(e => e.id || e.tagName),
})`, returnByValue: true });
console.log('DOM:', r.result?.result?.value);
console.log('--- network (non-200) ---');
for (const e of evts) {
  if (e.method === 'Network.responseReceived' && e.params.response.status !== 200) console.log(e.params.response.status, e.params.response.url.slice(0, 130));
  if (e.method === 'Network.loadingFailed') console.log('FAILED', e.params.errorText, (e.params.type || ''));
}
console.log('--- all console entries ---');
for (const e of evts) {
  if (e.method === 'Log.entryAdded') console.log('[' + e.params.entry.level + ']', e.params.entry.text.slice(0, 220));
  if (e.method === 'Runtime.consoleAPICalled') console.log('[api]', e.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 220));
  if (e.method === 'Runtime.exceptionThrown') console.log('[exc]', (e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text || '').slice(0, 400));
}
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
