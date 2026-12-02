// Headless check of the Starship game's difficulty: flies both missions with a
// simple autopilot that has only what a player has, a stick that steers
// and the one thrust button, and reports whether it makes it, with how
// much fuel and margin.
//   node tools/tune.mjs [--handoff] [--log [descent|hop] [cadet|pilot]]
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MISSIONS, DIFFICULTY, newGame, step, BOOSTER_RETURN, hangY, vehOf, shipPoints, stoppingDistance, predict, U, G, MAX_ACC } from "../src/physics.js";
import { handoff, ORBIT_DIFF, PLANET_R } from "../src/orbit.js";
import { CATCH, PAD_B, PAD_TOP, LEG_DROP, BUILDING } from "../src/model.js";

const DT = 1 / 120;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAP = 0.1; // the autopilot can't switch the thrust button faster than this (seconds)

// the stick: sets the turning rate, easing off near the tilt wanted
const steerTo = (g, pitch) => {
  const err = pitch - g.pitch;
  return Math.abs(err) < 0.2 ? 0 : clamp(-err / 4, -1, 1);
};

export function fly(mission, diff, { glide = true, burnMargin = 1.25, react = 0, log = false, careful = false } = {}) {
  const g = newGame(mission, diff);
  const tz = mission.target.z;
  const groundY = mission.id === "descent" ? hangY(g) * U : (PAD_TOP + LEG_DROP) * U;
  let phase = mission.id === "descent" ? "coast" : "climb", lastLog = -1;
  // a human-ish reaction lag: decisions only refresh every `react` seconds.
  // thr: the throttle wanted (null: engines off); vz: the sideways speed wanted
  // (null: hold the tilt asked for)
  const want = { pitch: g.pitch, thr: null, vz: null };
  let nextThink = 0;
  const hand = { burn: false, next: 0 }; // the thumb on the thrust button
  while (g.status === "flying" && g.t < 200) {
    if (g.t >= nextThink) {
      nextThink = g.t + react;
      const p = shipPoints(g), h = p.base[1] - groundY;
      let pitchCmd = g.pitch, thrCmd = null, vzCmd = null;
      if (phase === "coast") {
        if (vehOf(g).booster) pitchCmd = 0;
        else if (glide) {
          const path = predict(g, 30, 60), end = path[path.length - 1];
          pitchCmd = -90 + clamp((end[0] - tz) * -0.02, -12, 12);
        }
        if (h < stoppingDistance(g) * burnMargin + 120) phase = "burn";
      }
      if (phase === "climb") {
        // straight up past the building, then over
        pitchCmd = 0;
        thrCmd = 0.72;
        if (p.base[1] > (BUILDING.h + 0.9) * U) phase = "cruise";
      }
      if (phase === "burn" || phase === "cruise") {
        const dz = g.z - tz;
        vzCmd = clamp(-dz * 0.12, -18, 18);
        // the speed to fall at from this height, braking at 5.5 m/s² with margin to spare
        let vyWant = -clamp(Math.sqrt(2 * 5.5 * Math.max(0, h)) * 0.7, 1.0, 90);
        if (phase === "cruise") {
          vyWant = Math.abs(dz) > 40 ? clamp(((BUILDING.h + 1.2) * U - p.base[1]) * 0.3, -6, 6) : vyWant;
          if (Math.abs(dz) < 40) phase = "burn";
        }
        // careful: a gentle final approach from 70 m (8.5 m/s there, 1.5 m/s at the arms). Slower
        // than this crawls for 25 s in Pilot's gusts and runs the fuel down to the last few seconds
        if (careful && h < 70) vyWant = Math.max(vyWant, -(1.5 + h * 0.1));
        if (Math.abs(dz) > 6 && h < 25) vyWant = Math.max(vyWant, -1); // don't settle off-target
        const need = G + (vyWant - g.vy) * 2.5;
        thrCmd = clamp(need / MAX_ACC / Math.max(0.5, Math.cos((g.pitch * Math.PI) / 180)), 0, 1);
      }
      Object.assign(want, { pitch: pitchCmd, thr: thrCmd, vz: vzCmd });
    }
    // sideways: the stick leans the ship for the speed wanted
    if (want.vz != null) want.pitch = g.pitch < -60 ? 10 : clamp((want.vz - g.vz) * 1.4, -20, 20);
    // the hands: the stick steers to the tilt wanted; the button is
    // tapped on and off around the throttle wanted
    if (want.thr == null) hand.burn = false;
    else if (g.t >= hand.next) {
      if (hand.burn && g.thr > want.thr + 0.04) { hand.burn = false; hand.next = g.t + TAP; }
      else if (!hand.burn && g.thr < want.thr - 0.04) { hand.burn = true; hand.next = g.t + TAP; }
    }
    step(g, { burn: hand.burn, steer: steerTo(g, want.pitch) }, DT);
    if (log && Math.floor(g.t) !== lastLog) {
      lastLog = Math.floor(g.t);
      console.log(`  t=${g.t.toFixed(0)} ${phase} alt=${(shipPoints(g).base[1]).toFixed(0)} z=${g.z.toFixed(0)} vy=${g.vy.toFixed(1)} vz=${g.vz.toFixed(1)} p=${g.pitch.toFixed(0)} thr=${g.thr.toFixed(2)} fuel=${g.fuel.toFixed(1)}`);
    }
  }
  return g;
}

export const fmt = (g) => g.status === "caught" || g.status === "landed"
  ? `${g.status.toUpperCase()} t=${g.t.toFixed(1)}s fuel left ${(g.result.fuel * 100).toFixed(0)}% vy=${g.result.vy.toFixed(1)} vh=${g.result.vh.toFixed(1)} off=${g.result.offset.toFixed(1)}m score=${g.result.score} ${g.result.rating}`
  : `${g.status.toUpperCase()} t=${g.t.toFixed(1)}s "${g.reason}" z=${g.z.toFixed(0)} fuel=${g.fuel.toFixed(1)}`;

// the report runs when the tool is run directly, not when tools/tune-orbit.mjs
// imports fly() to fly the catch after its hand-off
const MAIN = !!process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url);
if (MAIN) {
  // no input at all: where does the belly-flop come down?
  {
    const g = newGame(MISSIONS.descent, DIFFICULTY.pilot);
    while (g.status === "flying") step(g, {}, DT);
    console.log(`descent, hands off: ${fmt(g)} (target z=${MISSIONS.descent.target.z.toFixed(0)})`);
  }
  for (const m of [MISSIONS.descent, MISSIONS.hop])
    for (const [dn, d] of Object.entries(DIFFICULTY)) {
      console.log(`${m.id}/${dn}: autopilot        ${fmt(fly(m, d))}`);
      console.log(`${m.id}/${dn}: 0.25 s reactions ${fmt(fly(m, d, { react: 0.25 }))}`);
      console.log(`${m.id}/${dn}: careful + 0.2 s  ${fmt(fly(m, d, { react: 0.2, careful: true }))}`);
      if (m.id === "descent") console.log(`${m.id}/${dn}: no glide steer   ${fmt(fly(m, d, { glide: false }))}`);
    }
  for (const [dn, d] of Object.entries(DIFFICULTY))
    for (const [n, opts] of [["autopilot", {}], ["0.25 s reactions", { react: 0.25 }], ["careful + 0.2 s", { react: 0.2, careful: true }]]) console.log(`booster/${dn}: ${n} ${fmt(fly(BOOSTER_RETURN, d, opts))}`);
  if (process.argv.includes("--log")) fly((process.argv[3] === "booster" ? BOOSTER_RETURN : MISSIONS[process.argv[3] || "descent"]), DIFFICULTY[process.argv[4] || "pilot"], { log: true });

  // the orbital mission hands the ship to the catch at 2.4 km, anywhere within
  // the landing-error window: check every hand-off can still be caught
  if (process.argv.includes("--handoff")) {
    const brief = (g) => (g.status === "caught" ? `CAUGHT (${g.result.vy.toFixed(1)} m/s, fuel ${Math.round(g.result.fuel * 100)}%)` : `CRASHED (${g.reason})`);
    for (const [dn, d] of Object.entries(ORBIT_DIFF)) {
      for (const k of [-1, -0.5, 0, 0.5, 1]) {
        const err = k * d.window; // km, + short of the site
        const h = handoff({ swept: 360 - err / (PLANET_R * (Math.PI / 180)), d, pitch: -90 });
        const m = { ...MISSIONS.descent, start: h.start };
        console.log(`${dn}, ${Math.abs(err).toFixed(0)} km ${err >= 0 ? "short" : "long"} (z=${h.start.z.toFixed(0)}): fast ${brief(fly(m, DIFFICULTY[dn], { react: 0.2 }))} | careful ${brief(fly(m, DIFFICULTY[dn], { react: 0.2, careful: true }))}`);
      }
    }
  }
}
