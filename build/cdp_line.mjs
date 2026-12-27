// Validates the racing-line model against ground truth: walk the actual
// offset path with getFrame and measure its real world length, then check
// that lineGain predicts it. If the maths is wrong, the inside line would
// either do nothing or hand out free speed.
const PORT = process.env.CDP_PORT || 9333;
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
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result?.result?.value;
};
for (let i = 0; i < 90; i++) { await sleep(500); if (await ev('!!(window.__game&&window.__game.track)')) break; }

const out = await ev(`(() => {
  const t = window.__game.track;
  const THREE_pos = { x: 0, y: 0, z: 0 };
  const N = 2000;
  const res = [];
  for (const L of [-5, -3, 0, 3, 5]) {
    // real length of the path at this constant lateral offset
    let len = 0, prev = null, gainIntegral = 0;
    for (let i = 0; i <= N; i++) {
      const p = (i / N) * t.totalLength;
      const pos = { x: 0, y: 0, z: 0 };
      const o = new (window.__game.scene.constructor)(); // unused, keep simple
      const v = { x: 0, y: 0, z: 0 };
      const P = new window.__game.player.group.position.constructor();
      const T = new window.__game.player.group.position.constructor();
      t.getFrame(p, L, P, T);
      if (prev) len += Math.hypot(P.x - prev.x, P.z - prev.z);
      prev = { x: P.x, z: P.z };
      gainIntegral += (t.totalLength / N) / t.lineGain(p, L);
    }
    res.push({ L, realLen: +len.toFixed(2), predicted: +gainIntegral.toFixed(2) });
  }
  return { totalLength: +t.totalLength.toFixed(2), res };
})()`);

console.log('centerline length:', out.totalLength);
console.log('lateral   real path   predicted by lineGain   error');
for (const r of out.res) {
  const err = Math.abs(r.realLen - r.predicted) / r.realLen;
  console.log(`${String(r.L).padStart(5)}   ${String(r.realLen).padStart(9)}   ${String(r.predicted).padStart(20)}   ${(err * 100).toFixed(2)}%`);
}

const results = [];
const check = (n, p, d = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  -- ' + d : ''}`); };
console.log('');

// Fidelity is only asserted across the part of the track a racer actually
// uses; the clamp deliberately diverges from true geometry at the extremes.
const midErr = out.res.filter((r) => Math.abs(r.L) <= 3)
  .map((r) => Math.abs(r.realLen - r.predicted) / r.realLen);
check('lineGain tracks real geometry within +/-3 units', Math.max(...midErr) < 0.03,
  `max error ${(Math.max(...midErr) * 100).toFixed(2)}%`);

const inside = out.res.find((r) => r.L === -5), outside = out.res.find((r) => r.L === 5);
const center = out.res.find((r) => r.L === 0);
const best = Math.min(inside.realLen, outside.realLen);
const saving = 1 - best / center.realLen;
check('the inside line is a real, meaningful saving', saving > 0.06 && saving < 0.2,
  `${(saving * 100).toFixed(1)}% shorter than the centerline`);
check('the wrong line genuinely costs distance',
  Math.max(inside.realLen, outside.realLen) > center.realLen * 1.05,
  `${(100 * (Math.max(inside.realLen, outside.realLen) / center.realLen - 1)).toFixed(1)}% longer`);

// The clamp must hold everywhere, including the sharpest apex at full lock.
const extremes = await ev(`(() => { const t = window.__game.track; let lo = 9, hi = 0;
  for (let i = 0; i < 4000; i++) { const p = (i / 4000) * t.totalLength;
    for (const L of [-5.5, -2, 0, 2, 5.5]) { const g = t.lineGain(p, L); if (g < lo) lo = g; if (g > hi) hi = g; } }
  return { lo: +lo.toFixed(4), hi: +hi.toFixed(4) }; })()`);
check('gain stays inside its clamp everywhere on the lap',
  extremes.hi <= 1.4001 && extremes.lo >= 0.7499, `range ${extremes.lo} .. ${extremes.hi}`);

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
await fetch(`http://127.0.0.1:${PORT}/json/close/${page.id}`);
process.exit(results.every(Boolean) ? 0 : 1);
