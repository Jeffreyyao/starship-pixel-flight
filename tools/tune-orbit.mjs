// Headless check of the orbital mission: the computer's flight from the pad to
// the hand-off over Starbase, at the game's own time warps, and whether the
// catch that follows comes off.
//   node tools/tune-orbit.mjs
import { newOrbitGame, step, autopilot, progradePitch, altOf, elements, handoff, ORBIT_DIFF, HANDOFF_ALT, ATMO } from "../src/orbit.js";
import { MISSIONS, DIFFICULTY } from "../src/physics.js";
import { fly as flyCatch } from "./tune.mjs";

function fly(diffKey, fast, fps) {
  const o = newOrbitGame(diffKey), notes = [];
  let warp = 1, real = 0, logAt = 0, nose = 0, seen = false, orbit = false, low = 1;
  while (o.status === "flying" && !(o.deorbited && altOf(o) < HANDOFF_ALT) && o.t < 6000) {
    const alt = altOf(o);
    const ph = o.auto?.phase, sp = Math.hypot(o.vu, o.vv), k = fast ? 2.5 : 1; // as orbitWarpWant in src/main.js
    const want = alt < 1 ? 1 : ph === "deorbit" ? (o.lit || Math.abs(o.pitch - 90) < 25 ? 1 : 5) : o.lit ? 4 : o.deorbited ? (Math.abs(o.w) > 4 && alt > ATMO + 12 ? 4 : alt > ATMO + 16 ? 30 * k : sp > 0.45 ? 9 * k : alt > 6 ? 12 : 4) : o.inOrbit ? (fast ? 120 : 30) : 10;
    warp *= Math.exp(Math.log(want / warp) * (1 - Math.exp((-1 / fps) * (want < warp ? 5 : 2))));
    real += 1 / fps;
    if (process.argv.includes("--log") && real > logAt) { logAt += 4; console.log(`  ${real.toFixed(0)} s: t=${o.t.toFixed(0)} ${ph} alt=${alt.toFixed(0)} v=${sp.toFixed(2)} pitch=${o.pitch.toFixed(0)} travel=${progradePitch(o).toFixed(0)} warp=${warp.toFixed(1)} fuel ${o.fuel1.toFixed(0)} ${o.fuel2.toFixed(0)}`); }
    let left = warp / fps;
    while (left > 1e-9 && o.status === "flying") {
      const h = Math.min(left, o.lit || altOf(o) < ATMO ? 0.03 : 0.25);
      step(o, autopilot(o), h, warp);
      left -= h;
      if (o.auto.phase === "ascent" || o.auto.phase === "deorbit") nose = Math.min(nose, o.pitch);
      if (o.phase === "ascent" && o.t > 6 && o.auto.phase === "ascent") low = Math.min(low, o.thr);
    }
    if (o.sep && !seen) { seen = true; notes.push(`staging ${o.t.toFixed(0)} s, ${altOf(o).toFixed(0)} km`); }
    if (o.auto?.phase === "orbit" && !orbit) { orbit = true; const e = elements(o); notes.push(`orbit ${o.t.toFixed(0)} s, ${e.pe.toFixed(0)} x ${e.ap.toFixed(0)} km, lowest nose ${nose.toFixed(0)}, lowest throttle on the way ${Math.round(low * 100)}%`); }
  }
  if (o.status !== "flying") return `CRASHED t=${o.t.toFixed(0)} "${o.reason}"`;
  const h = handoff(o);
  const g = flyCatch({ ...MISSIONS.descent, start: h.start, tank: h.tank }, DIFFICULTY[diffKey], { react: 0.2, careful: true });
  return `${h.ok ? "HANDOFF" : "OFF TARGET"} ${notes.join("; ")}; ${real.toFixed(0)} s on screen, err=${h.err.toFixed(1)} km (limit ${o.d.window}) ship fuel ${o.fuel2.toFixed(0)} s = ${((o.fuel2 / o.fuel2_0) * 100).toFixed(0)}% heat ${o.heat.toFixed(2)}; catch: ${g.status} ${g.reason}, fuel ${((g.fuel / g.fuel0) * 100).toFixed(1)}%`;
}
for (const dk of Object.keys(ORBIT_DIFF)) for (const fast of [false, true]) for (const fps of [30, 60, 120]) console.log(`${dk}${fast ? " fast" : ""} ${fps} fps: ${fly(dk, fast, fps)}`);
