// Race manager: lap counting, live standings, and finish detection for a
// fixed-lap race across any mix of racers that expose getRaceState().
// 2 laps, not 3. Measured headlessly: a 3-lap race ran ~48s at an average
// skill level, which is far too long for a tap-to-hop mobile game where the
// whole loop is one rhythm. Two laps lands around 30s.
export const LAPS = 2;

export function createRace(trackTotalLength, racers) {
  const startTime = performance.now();
  const finishOrder = [];
  let over = false;

  function metricFor(r) {
    const st = r.getRaceState();
    return st.lapCount * trackTotalLength + st.progress;
  }

  function update() {
    if (over) return;
    for (const r of racers) {
      const st = r.getRaceState();
      if (st.lapCount >= LAPS && !finishOrder.some((f) => f.racer === r)) {
        finishOrder.push({
          racer: r,
          name: r.isPlayer ? '你' : r.name,
          isPlayer: r.isPlayer,
          timeMs: performance.now() - startTime,
          bestTier: st.bestTier,
        });
        if (r.isPlayer) over = true; // results screen fires once the player crosses the line
      }
    }
  }

  function getStandings() {
    const ranked = [...racers].sort((a, b) => metricFor(b) - metricFor(a));
    return ranked.map((r, i) => {
      const st = r.getRaceState();
      return {
        rank: i + 1,
        name: r.isPlayer ? '你' : r.name,
        isPlayer: r.isPlayer,
        lap: Math.min(st.lapCount + 1, LAPS),
      };
    });
  }

  function getResults() {
    // Finished racers keep their real crossing order/time; anyone still
    // out on the track is appended ranked by current standing, with no
    // official time since they hadn't finished when the player did.
    const finishedSet = new Set(finishOrder.map((f) => f.racer));
    const unfinished = racers.filter((r) => !finishedSet.has(r));
    const unfinishedRanked = [...unfinished].sort((a, b) => metricFor(b) - metricFor(a));
    const rows = finishOrder.map((f) => ({ name: f.name, isPlayer: f.isPlayer, timeMs: f.timeMs, bestTier: f.bestTier }));
    for (const r of unfinishedRanked) {
      const st = r.getRaceState();
      rows.push({ name: r.isPlayer ? '你' : r.name, isPlayer: r.isPlayer, timeMs: null, bestTier: st.bestTier });
    }
    // Public rows are plain display fields only - deliberately no `racer`
    // object reference, since that holds a THREE.Group with a circular
    // scene-graph parent chain (a trap for anything that serializes a
    // result row wholesale, e.g. console/debug tooling).
    return rows.map((row, i) => ({ ...row, rank: i + 1 }));
  }

  return {
    update,
    getStandings,
    getResults,
    get isOver() { return over; },
  };
}
