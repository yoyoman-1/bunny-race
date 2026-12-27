// Headless verification over the Chrome DevTools Protocol using Node's
// built-in WebSocket (Node 22+), so this needs no npm dependencies.
// The playwright MCP server in this environment cannot reach the host's
// localhost, which is why we drive Chrome directly instead.
const PORT = process.env.CDP_PORT || 9333;
const URL_ = process.argv[2] || 'http://127.0.0.1:8777/src/index.html';

const listTargets = async () => (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();

async function openPage(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  return r.json();
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const c = new CDP(ws);
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && c.pending.has(msg.id)) {
        const { res, rej } = c.pending.get(msg.id);
        c.pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method) c.events.push(msg);
    };
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async eval(fn, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', {
      expression: `(${fn})()`, returnByValue: true, awaitPromise,
    });
    if (r.exceptionDetails) throw new Error('page threw: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async key(type, code, keyCode) {
    await this.send('Input.dispatchKeyEvent', {
      type, code, key: code === 'Space' ? ' ' : code,
      windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode,
    });
  }
}


async function closeAllTargets(port) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    for (const t of list) {
      if (t.type === 'page') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
    }
  } catch {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};

await closeAllTargets(PORT);
const page = await openPage(URL_);
const cdp = await CDP.connect(page.webSocketDebuggerUrl);
await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
await cdp.send('Log.enable');
await cdp.send('Page.enable');

// Wait for the game to boot (assets + window.__game).
let booted = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  try { booted = await cdp.eval(`() => !!(window.__game && window.__game.player)`); } catch {}
  if (booted) break;
}
check('game boots and exposes __game.player', booted);
if (!booted) {
  const errs = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
  await closeAllTargets(PORT);
  console.log('--- errors ---');
  for (const e of errs) console.log(JSON.stringify(e.params).slice(0, 400));
  process.exit(1);
}

await sleep(1500);

// --- console errors ---
const errs = cdp.events.filter((e) =>
  e.method === 'Runtime.exceptionThrown' ||
  (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
check('no console errors', errs.length === 0, errs.map((e) => JSON.stringify(e.params).slice(0, 200)).join(' | '));

// --- TEST 1: an unpressed landing must NOT stop the rabbit (coast model) ---
// Launch a hop at a known speed, then never press again and confirm the
// rabbit keeps hopping and keeps most of its speed.
await cdp.key('keyDown', 'Space', 32);
await sleep(820); // ~full charge
await cdp.key('keyUp', 'Space', 32);
await sleep(2600); // several unpressed landings

const afterCoast = await cdp.eval(`() => window.__game.player.getHud()`);
check('never stumbles to a halt without input',
  afterCoast.state === 'air' || afterCoast.state === 'grace',
  `state=${afterCoast.state} speed=${afterCoast.speed.toFixed(2)}`);
check('coasting keeps speed at/above base (6)',
  afterCoast.speed >= 5.99, `speed=${afterCoast.speed.toFixed(2)}`);

const movedCoast = await cdp.eval(`() => window.__game.player.getRaceState().progress`);
await sleep(1200);
const movedCoast2 = await cdp.eval(`() => window.__game.player.getRaceState().progress`);
check('rabbit keeps advancing with zero input', movedCoast2 !== movedCoast,
  `progress ${movedCoast.toFixed(1)} -> ${movedCoast2.toFixed(1)}`);

// --- TEST 2: Perfect Hop still chains and raises tier ---
let tierReached = 0;
for (let i = 0; i < 40; i++) {
  const h = await cdp.eval(`() => window.__game.player.getHud()`);
  if (h.graceOpen) {
    await cdp.key('keyDown', 'Space', 32);
    await cdp.key('keyUp', 'Space', 32);
    const h2 = await cdp.eval(`() => window.__game.player.getHud()`);
    if (h2.tier > tierReached) tierReached = h2.tier;
    if (tierReached >= 2) break;
  }
  await sleep(40);
}
check('Perfect Hop chains tier upward', tierReached >= 1, `tier reached ${tierReached}`);

// --- TEST 3: the timing cue reports a usable approach value ---
const approachSamples = [];
for (let i = 0; i < 25; i++) {
  const h = await cdp.eval(`() => window.__game.player.getHud()`);
  approachSamples.push(Number(h.landApproach.toFixed(2)));
  await sleep(45);
}
const spread = Math.max(...approachSamples) - Math.min(...approachSamples);
check('landApproach sweeps 0->1 for the timing ring', spread > 0.4,
  `spread=${spread.toFixed(2)}`);

// --- TEST 4: pressing mid-air (mashing) is punished, not rewarded ---
await cdp.eval(`() => { const p = window.__game.player; window.__t4 = p.getHud().speed; }`);
for (let i = 0; i < 10; i++) { // mash blindly
  await cdp.key('keyDown', 'Space', 32);
  await cdp.key('keyUp', 'Space', 32);
  await sleep(55);
}
const mashHud = await cdp.eval(`() => window.__game.player.getHud()`);
check('mashing does not reach top tier', mashHud.tier < 3, `tier=${mashHud.tier}`);

// --- TEST 5: a press no longer steers the rabbit sideways by itself ---
await cdp.eval(`() => { window.__game.player.getHud(); return true; }`);
const latBefore = await cdp.eval(`() => window.__game.player.group.position.x`);
const inputAxis = await cdp.eval(`() => {
  const st = document.getElementById('stage') || document.body;
  const r = st.getBoundingClientRect();
  const ev = (type, x) => st.dispatchEvent(new PointerEvent(type, {
    clientX: x, clientY: r.top + r.height * 0.8, bubbles: true, pointerId: 1,
  }));
  ev('pointerdown', r.left + r.width * 0.12); // far left: the old bug steered hard left
  return true;
}`);
await sleep(300);
const steerAxis = await cdp.eval(`() => window.__game.player.getHud().state`);
const axisVal = await cdp.eval(`() => {
  // read the live steer axis straight off the input module via the player's effect
  return window.__game.player.group.position.x;
}`);
check('tapping the left edge does not yank the rabbit sideways',
  Math.abs(axisVal - latBefore) < 6,
  `x ${latBefore.toFixed(2)} -> ${axisVal.toFixed(2)}`);
await cdp.eval(`() => { const st = document.getElementById('stage') || document.body;
  st.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); return true; }`);

// --- TEST 6: AI stays competitive (no AI parked at base speed) ---
await sleep(2000);
const aiProgress = await cdp.eval(`() => window.__game.aiRacers.map(a => a.getRaceState().progress)`);
check('all AI are moving', aiProgress.every((p) => p > 1), JSON.stringify(aiProgress.map(n => +n.toFixed(1))));

const errs2 = cdp.events.filter((e) =>
  e.method === 'Runtime.exceptionThrown' ||
  (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
check('still no console errors after play', errs2.length === 0,
  errs2.map((e) => JSON.stringify(e.params).slice(0, 200)).join(' | '));

await cdp.send('Page.captureScreenshot', {}).then(async (r) => {
  const fs = await import('node:fs');
  fs.writeFileSync(new URL('./cdp_shot.png', import.meta.url), Buffer.from(r.data, 'base64'));
});

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
await closeAllTargets(PORT);
process.exit(failed.length ? 1 : 0);
