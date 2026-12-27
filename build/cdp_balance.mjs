// Balance simulation: play the race headlessly with a scripted "player" that
// hits the Perfect window with a fixed probability, then read the standings.
// Answers the question the unit checks cannot: at a given skill level, where
// does the player actually place against the three AI?
const PORT = process.env.CDP_PORT || 9333;
const URL_ = 'http://127.0.0.1:8777/src/index.html';
const HIT_RATES = [0.4, 0.6, 0.8, 0.95];
const TRIALS = 2; // the tier walk is stochastic; one race per rate is noise


async function closeAllTargets(port) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    for (const t of list) {
      if (t.type === 'page') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
    }
  } catch {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  return r.json();
}
async function closePage(id) { await fetch(`http://127.0.0.1:${PORT}/json/close/${id}`); }

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); }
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
      }
    };
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
}

// Installed in-page so the press lands on the exact frame the window opens -
// a CDP round-trip per frame would be far too coarse to model skill.
const AUTOPLAY = (hit) => `
new Promise((resolve) => {
  const g = window.__game, p = g.player;
  const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true }));
  let started = false, wasGrace = false, hops = 0, hits = 0;
  const t0 = performance.now();
  const tick = () => {
    const h = p.getHud();
    if (!started) {
      if (h.state === 'idle') { key('keydown'); setTimeout(() => key('keyup'), 700); started = true; }
      return requestAnimationFrame(tick);
    }
    if (h.graceOpen && !wasGrace) {
      hops++;
      if (Math.random() < ${hit}) { hits++; key('keydown'); key('keyup'); }
    }
    // Steer toward the inside of the bend at the same skill level, otherwise
    // the simulated player runs the centerline while every AI hugs the line -
    // which would read as a difficulty problem rather than a steering one.
    const k = g.track.curvatureAt(g.player.getRaceState().progress + 8);
    const want = Math.sign(k) * g.track.halfWidth * 0.78 * ${hit};
    // Closed loop on the player's REAL lateral position. Driving an open loop
    // off a virtual variable (the first version of this) just held the arrow
    // key down until the rabbit was out in the grass, which looked like a
    // difficulty problem and was actually a broken simulated controller.
    const err = want - h.lateral;
    // ArrowRight now DECREASES lateral (+lateral is track-left; the game used
    // to be inverted and this controller was written against that). Keep the
    // mapping explicit so it cannot silently flip again.
    const dir = err > 0.35 ? 'ArrowLeft' : err < -0.35 ? 'ArrowRight' : null;
    if (dir !== g.__dir) {
      if (g.__dir) window.dispatchEvent(new KeyboardEvent('keyup', { code: g.__dir }));
      if (dir) window.dispatchEvent(new KeyboardEvent('keydown', { code: dir }));
      g.__dir = dir;
    }
    wasGrace = h.graceOpen;
    if (g.race && g.race.isOver) {
      return resolve({ results: g.race.getResults(), hops, hits, ms: performance.now() - t0 });
    }
    if (performance.now() - t0 > 240000) {
      return resolve({ results: g.race.getStandings(), hops, hits, ms: -1, timedOut: true });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})`;

console.log('hit%  place  player_time  field');
for (const hit of HIT_RATES) for (let trial = 0; trial < TRIALS; trial++) {
  await closeAllTargets(PORT);
  const page = await openPage(URL_);
  const cdp = await CDP.connect(page.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  // three.js comes from a CDN, so a cold tab can take a while (and can fail
  // outright under rapid repeat loads). Poll generously and reload once.
  let ok = false;
  for (let attempt = 0; attempt < 2 && !ok; attempt++) {
    for (let i = 0; i < 90; i++) {
      await sleep(500);
      try { ok = await cdp.eval('!!(window.__game && window.__game.player && window.__game.race)'); } catch {}
      if (ok) break;
    }
    if (!ok) { try { await cdp.send('Page.enable'); await cdp.eval('location.reload()'); } catch {} }
  }
  if (!ok) { console.log(`${hit}: game never booted`); await closePage(page.id); continue; }

  const out = await cdp.eval(AUTOPLAY(hit));
  const rows = out.results || [];
  const me = rows.find((r) => r.isPlayer);
  const field = rows.map((r) => `${r.rank}.${r.name}${r.timeMs ? '(' + (r.timeMs / 1000).toFixed(1) + 's)' : ''}`).join(' ');
  console.log(`${(hit * 100).toFixed(0).padStart(3)}%   ${String(me ? me.rank : '?').padStart(2)}    ${me && me.timeMs ? (me.timeMs / 1000).toFixed(1) + 's' : '  --  '}      ${field}`);
  console.log(`       windows seen ${out.hops}, pressed ${out.hits}${out.timedOut ? '  [TIMED OUT]' : ''}`);
  await closePage(page.id);
  await sleep(2000); // let the CDN breathe between runs
}
