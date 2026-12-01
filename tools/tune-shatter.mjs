// Headless check of facilities breaking where the ship hits them (src/shatter.js):
// flies a ship into each of them and reports what gives way at the impact,
// when the toppling part lets go and lands, when everything is at rest, and
// how far the pieces end up from where they started. Nothing here renders.
//   node tools/tune-shatter.mjs
import { buildSite, ARM_Y } from "../src/model.js";
import { newShatter, stepShatter } from "../src/shatter.js";

const site = Object.fromEntries(buildSite().map((d) => [d.name, d]));
// the arms in world space, as the game has them: hinge at (±0.225, ARM_Y, 0.25), swung open by 0.85 rad about y
const arm = (m, sx) => {
  const a = -sx * 0.85, c = Math.cos(a), sn = Math.sin(a), o = [sx * 0.225, ARM_Y, 0.25];
  const f = (p) => [o[0] + c * p[0] + sn * p[2], o[1] + p[1], o[2] - sn * p[0] + c * p[2]];
  return { c: f(m.c), pts: m.pts.map(f) };
};

// one crash: parts (meshes that break), where the ship hits (p) and how fast
// it is going (v), whether the chopsticks ride down with the tower
const run = (label, parts, hit) => {
  const members = [];
  for (const name of parts) {
    const sx = name === "armL" ? -1 : name === "armR" ? 1 : 0;
    for (const m of site[name].members) members.push(sx ? { ...arm(m, sx), ride: hit.ride } : { ...m });
  }
  const s = newShatter(members, hit);
  const count = (k) => s.state.reduce((n, v) => n + (v === k), 0);
  const log = [`   at the impact: ${count(0)} left standing, ${count(1)} thrown loose, ${count(2)} to topple`];
  let t = 0, phase = s.phase;
  while (s.active && t < 20) {
    const was = s.phase;
    stepShatter(s, 1 / 60); t += 1 / 60;
    if (was !== s.phase) log.push(`   ${s.phase === 2 ? "the crushed joint gives way" : "it lands and comes apart"} at ${t.toFixed(2)} s`);
  }
  const loose = Array.from({ length: s.n }, (_, m) => m).filter((m) => s.state[m] === 1);
  const travel = loose.map((m) => Math.hypot(s.pos[m * 3] - s.C0[m * 3], s.pos[m * 3 + 2] - s.C0[m * 3 + 2])).sort((a, b) => a - b);
  const pct = (f) => travel[Math.min(travel.length - 1, Math.floor(travel.length * f))].toFixed(1);
  let low = 1e9, high = -1e9;
  for (const m of loose) for (let j = m * s.per; j < (m + 1) * s.per; j++) { low = Math.min(low, s.P[j * 3 + 1]); high = Math.max(high, s.P[j * 3 + 1]); }
  log.push(`   ${s.active ? `STILL MOVING after ${t.toFixed(0)} s` : `at rest at ${t.toFixed(2)} s`}; loose pieces travel median ${pct(0.5)}, 90% ${pct(0.9)}, farthest ${pct(1)} units; they end between y = ${low.toFixed(3)} and ${high.toFixed(2)}`);
  console.log(`${label} (${s.n} members)\n${log.join("\n")}`);
};

const tower = ["tower", "armL", "armR"];
const T = (y, dir) => ({ p: [0, y, dir * 0.44], v: [0, -0.08, -0.22 * dir], blast: 1.3, speed: 1, topple: 0.55, axis: [0, 0], hinge: 0.2, dir: -dir, ride: y < ARM_Y });
console.log("the tower, hit low, middle and high, from either side");
run("tower, from +z, 1.1 up", tower, T(1.09, 1));
run("tower, from -z, 1.7 up", tower, { ...T(1.7, -1) });
run("tower, from +z, 3.1 up", tower, T(3.09, 1));
console.log("the rest");
run("launch mount", ["tower"], { p: [0, 0.71, 0.62], v: [0, -0.5, 0], blast: 0.6, speed: 0.6, topple: 0, axis: [0, 0.62], hinge: 0.2, dir: -1 });
run("chopsticks", ["armL", "armR"], { p: [0, 2.14, 0.62], v: [0, -0.84, 0], blast: 0.6, speed: 0.5, topple: 0, axis: [0, 0], hinge: 0, dir: -1 });
run("high bay", ["bay"], { p: [0, 0.87, -8.55], v: [0, 0.1, 0.32], blast: 0.9, speed: 0.5, topple: 1.0, axis: [0, -9], hinge: 0.45, dir: -1, shock: 0.35 });
run("high bay, high up", ["bay"], { p: [0, 2.2, -8.55], v: [0, -1, 0.32], blast: 0.9, speed: 0.5, topple: 1.0, axis: [0, -9], hinge: 0.45, dir: -1, shock: 0.35 });
run("pad B", ["padB"], { p: [0, 0.1, -3.4], v: [0, -1.32, 0], blast: 0.7, speed: 0.5, topple: 0, axis: [0, -3.4], hinge: 0, dir: 1 });
