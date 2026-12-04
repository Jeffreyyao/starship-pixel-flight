// Headless check of facilities breaking where the ship hits them (src/shatter.js):
// flies a ship into each of them and reports what gives way at the impact,
// when the toppling part lets go and lands, when everything is at rest, and
// how far the pieces end up from where they started. Nothing here renders.
//   node tools/tune-shatter.mjs
import { buildSite, buildShip, buildBooster, ARM_Y, PAD_A, PAD_B, PAD_R, PAD_TOP, shoreAt, duneHeight } from "../src/model.js";
import { newShatter, newShipWreck, stepShatter } from "../src/shatter.js";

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

// Starship and Super Heavy wreck simulations across crash scenarios
const shipParts = buildShip(), boosterPart = buildBooster();
const floor = (x, z) => (Math.hypot(x, z - PAD_A) < PAD_R || Math.hypot(x, z - PAD_B) < PAD_R ? PAD_TOP : duneHeight(x, z));
const water = (x, z) => z > shoreAt(x);
const poseMembers = (parts, y0, z0, pitchDeg, legs = false) => {
  const th = (pitchDeg * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
  const world = ([x, y, z]) => [x, y0 + y * cs - z * sn, z0 + y * sn + z * cs];
  const out = [];
  for (const d of parts) {
    if (d.name === "legs" && !legs) continue;
    const [ox, oy, oz] = d.pos;
    for (const m of d.members) {
      const local = ([x, y, z]) => world([ox + x, oy + y, oz + z]);
      out.push({ c: local(m.c), pts: m.pts.map(local) });
    }
  }
  return { members: out, base: world([0, 0, 0]), nose: world([0, parts === shipParts ? 1.93 : 2.3, 0]) };
};

const runWreck = (label, posed, crash) => {
  const s = newShipWreck(posed.members, { ...crash, base: posed.base, nose: posed.nose, floor, water });
  const count = (k) => s.state.reduce((n, v) => n + (v === k), 0);
  const log = [`   at the blast: ${count(1)} blown loose, ${count(2)} in tumbling hulk`];
  let t = 0;
  while (s.active && t < 20) {
    const was = s.phase;
    stepShatter(s, 1 / 60); t += 1 / 60;
    if (was !== s.phase) log.push(`   the hulk slams down and breaks apart at ${t.toFixed(2)} s`);
  }
  const travel = Array.from({ length: s.n }, (_, m) => Math.hypot(s.pos[m * 3] - s.C0[m * 3], s.pos[m * 3 + 2] - s.C0[m * 3 + 2])).sort((a, b) => a - b);
  const pct = (f) => travel[Math.min(travel.length - 1, Math.floor(travel.length * f))].toFixed(1);
  console.log(`${label} (${s.n} members)\n${log.join("\n")}\n   ${s.active ? `STILL MOVING after ${t.toFixed(0)} s` : `at rest at ${t.toFixed(2)} s`}; pieces travel median ${pct(0.5)}, 90% ${pct(0.9)}, farthest ${pct(1)} units`);
};

console.log("starship & super heavy wrecks");
runWreck("ship, hard landing on pad B", poseMembers(shipParts, PAD_TOP + 0.07, PAD_B, 6, true), { p: [0, PAD_TOP, PAD_B], v: [0, -0.5, -0.1] });
runWreck("ship, belly-flop ground slam", poseMembers(shipParts, 0.2, 1.8, -88), { p: [0, 0.05, 0.9], v: [0, -3.4, -0.9] });
runWreck("ship, mid-air tower hit", poseMembers(shipParts, 1.6, 0.44, -20), { p: [0, 2.2, 0.25], v: [0, -1.2, -0.8] });
runWreck("ship, splashdown in the Gulf", poseMembers(shipParts, 0.05, 5.2, -15), { p: [0, 0, 5.2], v: [0, -2.0, 0.4] });
runWreck("booster, hard catch crash", poseMembers([boosterPart], 0.71, 0.62, 4), { p: [0, 0.71, 0.62], v: [0, -0.9, -0.15] });
