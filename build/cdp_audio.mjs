// Verifies the audio layer without speakers: patch AudioContext so every
// oscillator / buffer source / gain created is logged, then play and check
// the right sounds fire at the right moments.
const PORT = process.env.CDP_PORT || 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const t of (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json())) {
  if (t.type === 'page') await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});
}
const page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('http://127.0.0.1:8777/src/index.html')}`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pending = new Map(); const evts = [];
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } else if (msg.method) evts.push(msg); };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};

// Instrument before the first gesture so the very first context is captured.
await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__sfxLog = [];
  const AC = window.AudioContext;
  window.AudioContext = function (...a) {
    const c = new AC(...a);
    window.__ctx = c;
    const oo = c.createOscillator.bind(c);
    c.createOscillator = () => {
      const o = oo();
      const sv = o.frequency.setValueAtTime.bind(o.frequency);
      o.frequency.setValueAtTime = (v, t) => { o.__f = v; return sv(v, t); };
      const st = o.start.bind(o);
      o.start = (...s) => { window.__sfxLog.push({ k: 'osc', f: o.__f ?? o.frequency.value, t: o.type }); return st(...s); };
      return o;
    };
    const bs = c.createBufferSource.bind(c);
    c.createBufferSource = () => { const b = bs(); const st = b.start.bind(b);
      b.start = (...s) => { window.__sfxLog.push({ k: 'noise' }); return st(...s); }; return b; };
    return c;
  };
` });
await send('Page.reload');

const results = [];
const check = (n, p, d = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  -- ' + d : ''}`); };

for (let i = 0; i < 90; i++) { await sleep(500); if (await ev('!!(window.__game&&window.__game.player)')) break; }
check('game booted', !!(await ev('!!(window.__game&&window.__game.player)')));

check('no AudioContext before any gesture', !(await ev('!!window.__ctx')));

const key = async (type) => send('Input.dispatchKeyEvent', {
  type, code: 'Space', key: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32,
});
// First press via CDP so the event is TRUSTED - a synthetic KeyboardEvent
// cannot unlock audio, by design, in every browser.
await key('keyDown');
await sleep(300);
check('first press creates the AudioContext', !!(await ev('!!window.__ctx')));
check('context is running (not suspended)', (await ev('window.__ctx && window.__ctx.state')) === 'running',
  'state=' + await ev('window.__ctx && window.__ctx.state'));
const chargeCount = await ev('window.__sfxLog.filter(e=>e.k==="osc").length');
check('charge tone starts while held', chargeCount >= 1, `${chargeCount} oscillator(s)`);

await key('keyUp');
await sleep(200);
const afterLaunch = await ev('window.__sfxLog.length');
check('release fires a launch sound', afterLaunch > chargeCount, `log grew to ${afterLaunch}`);

// Play a while hitting every window; the Perfect ping should climb the scale.
await ev(`(() => { window.__sfxLog.length = 0;
  const k=(t)=>window.dispatchEvent(new KeyboardEvent(t,{code:'Space',key:' '}));
  window.__auto = setInterval(() => { const h = window.__game.player.getHud();
    if (h.graceOpen) { k('keydown'); k('keyup'); } }, 16); return 1; })()`);
await sleep(6000);
await ev('clearInterval(window.__auto)');
const log = await ev('JSON.stringify(window.__sfxLog)');
const entries = JSON.parse(log);
const freqs = entries.filter((e) => e.k === 'osc' && e.t === 'sine').map((e) => Math.round(e.f));
const ticks = entries.filter((e) => e.k === 'osc' && e.t === 'square').length;
const noises = entries.filter((e) => e.k === 'noise').length;
check('landing tick fires on every landing', ticks >= 3, `${ticks} ticks`);
check('landing thud fires', noises >= 3, `${noises} noise bursts`);
const scale = [523, 659, 784, 1047];
const onScale = freqs.filter((f) => scale.some((s) => Math.abs(f - s) < 3));
check('Perfect pings land on the intended scale', onScale.length >= 3,
  `${onScale.length} of ${freqs.length} sine tones: ${[...new Set(onScale)].join(',')}`);
check('ping pitch rises with the chain', new Set(onScale).size >= 2,
  `distinct pitches: ${[...new Set(onScale)].sort((a, b) => a - b).join(',')}`);

// Mute must silence everything.
// Click the real mute button rather than importing the module: a hardcoded
// ?v= in a dynamic import pulls a SECOND copy of audio.js with its own
// module state, so muting it does nothing to the one the game is using.
await ev(`(()=>{ document.getElementById('muteBtn').click(); return 1; })()`);
check('mute button shows the muted icon',
  (await ev(`document.getElementById('muteBtn').textContent`)) === '\u{1F507}');
await ev('window.__sfxLog.length = 0');
await ev(`(()=>{ const k=(t)=>window.dispatchEvent(new KeyboardEvent(t,{code:'Space',key:' '})); k('keydown'); k('keyup'); return 1; })()`);
await sleep(1500);
check('mute stops all sound', (await ev('window.__sfxLog.length')) === 0,
  `${await ev('window.__sfxLog.length')} sounds after mute`);

const errs = evts.filter((e) => e.method === 'Runtime.exceptionThrown' ||
  (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
for (const e of evts) {
  if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) {
    console.log('  HTTP', e.params.response.status, e.params.response.url);
  }
}
check('no console errors', errs.length === 0, errs.map((e) => JSON.stringify(e.params).slice(0, 160)).join(' | '));

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
process.exit(results.every(Boolean) ? 0 : 1);
