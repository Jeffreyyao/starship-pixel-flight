// Headless check of the orbital mission: an autopilot with only what a player
// has, a drag that sets the tilt and the one thrust button, flies the gravity
// turn, circularises, goes once round, deorbits and reenters, and reports
// where it hands over to the catch, and whether that catch comes off.
//   node tools/tune-orbit.mjs [--log]
import { newOrbitGame, step, altOf, elements, guidePitch, landingError, handoff, attitude, reentryPitch, ORBIT_DIFF, HANDOFF_ALT } from "../src/orbit.js";
import { MISSIONS, DIFFICULTY } from "../src/physics.js";
import { fly as flyCatch } from "./tune.mjs";

const LOG = process.argv.includes("--log");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAP = 0.1; // the autopilot can't switch the thrust button faster than this (seconds)

function fly(diffKey, { react = 0, sloppy = 0, deorbitAt = 260 } = {}) {
  const o = newOrbitGame(diffKey);
  let phase = "ascent", nextThink = 0, err = null, lastLog = -1, errAt = -1; const log = [];
  const want = { pitch: o.pitch, thr: null }; // thr: the throttle wanted, null for engines off
  const hand = { burn: false, next: 0 }; // the thumb on the thrust button
  const dt = 0.05;
  while (o.status === "flying" && !(o.inOrbit && altOf(o) < HANDOFF_ALT) && o.t < 6000) {
    if (o.t >= nextThink) {
      nextThink = o.t + react;
      const alt = altOf(o), el = elements(o);
      const a = attitude(o), vr = o.vu * a.f.ru + o.vv * a.f.rv;
      let pitch = o.pitch, thr = null;
      if (phase === "ascent") {
        pitch = guidePitch(o) + (alt > 1.5 ? sloppy * Math.sin(o.t * 0.3) * 5 : 0);
        thr = 1;
        if (el.ap > 90) { phase = "coast"; log.push(`stage ${o.stage} at ap ${el.ap.toFixed(0)}`); }
      } else if (phase === "coast") {
        pitch = -90;
        if (vr < 0.002) phase = "circ";
      } else if (phase === "circ") {
        pitch = -90; thr = 1;
        if (el.pe > 82) { phase = "orbit"; }
      } else if (phase === "orbit") {
        pitch = 90; // point retrograde, ready
        if (o.swept > deorbitAt) phase = "deorbit";
      } else if (phase === "deorbit") {
        pitch = 90;
        // once pointed, tap the button so the engines just stay lit: fine control of the landing point
        if (Math.abs(o.pitch - 90) < 8) thr = 0.45;
        if (o.t > errAt) { errAt = o.t + 0.1; err = landingError(o); }
        if ((err !== null && err > -2) || o.fuel2 <= 0) { phase = "reentry"; log.push(`deorbit cut at err ${err.toFixed(1)}, swept ${o.swept.toFixed(0)}`); }
      } else if (phase === "reentry") {
        if (o.t > errAt) { errAt = o.t + 3; err = landingError(o); }
        // belly into the flow; less angle of attack stretches the glide, more shortens it
        pitch = reentryPitch(o, 75 - (err === null ? 0 : clamp(err * 0.6, -15, 25)));
      }
      want.pitch = pitch;
      want.thr = thr;
    }
    // the hands: the drag holds the tilt where it was asked for; the button is
    // tapped on and off around the throttle wanted
    if (want.thr == null) hand.burn = false;
    else if (o.t >= hand.next) {
      if (hand.burn && o.thr > want.thr + 0.04) { hand.burn = false; hand.next = o.t + TAP; }
      else if (!hand.burn && o.thr < want.thr - 0.04) { hand.burn = true; hand.next = o.t + TAP; }
    }
    step(o, { burn: hand.burn, drag: want.pitch }, dt);
    if (LOG && Math.floor(o.t / 10) !== lastLog) {
      lastLog = Math.floor(o.t / 10);
      const el = elements(o);
      console.log(`  t=${o.t.toFixed(0)} ${phase}/${o.phase} st${o.stage} alt=${altOf(o).toFixed(1)} v=${Math.hypot(o.vu, o.vv).toFixed(3)} ap=${el.ap.toFixed(0)} pe=${el.pe.toFixed(0)} p=${o.pitch.toFixed(0)} swept=${o.swept.toFixed(0)} f1=${o.fuel1.toFixed(0)} f2=${o.fuel2.toFixed(1)} heat=${o.heat.toFixed(2)} err=${err?.toFixed(1)}`);
    }
  }
  if (LOG || process.argv.includes("--sweep")) console.log("   ", log.join("; "));
  if (o.status !== "flying") return `CRASHED t=${o.t.toFixed(0)} "${o.reason}" fuel2=${o.fuel2.toFixed(1)}`;
  const h = handoff(o);
  // the catch that follows, flown fast and flown carefully
  const catchIt = (opts) => { const g = flyCatch({ ...MISSIONS.descent, start: h.start }, DIFFICULTY[diffKey], opts); return g.status === "caught" ? `CAUGHT (${g.result.vy.toFixed(1)} m/s)` : `CRASHED (${g.reason})`; };
  return `${h.ok ? "HANDOFF" : "OFF TARGET"} t=${o.t.toFixed(0)}s err=${h.err.toFixed(1)} km (window ±${o.d.window}) ship fuel left ${((o.fuel2 / o.fuel2_0) * 100).toFixed(0)}% heat=${o.heat.toFixed(2)} · then the catch: fast ${catchIt({ react: 0.2 })}, careful ${catchIt({ react: 0.2, careful: true })}`;
}

if (process.argv.includes("--sweep")) {
  for (let at = 180; at <= 320; at += 10) console.log(`deorbit at ${at}°: ${fly("cadet", { deorbitAt: at })}`);
  process.exit(0);
}
for (const dk of Object.keys(ORBIT_DIFF)) {
  console.log(`orbit/${dk}: autopilot       ${fly(dk)}`);
  console.log(`orbit/${dk}: 0.3 s, sloppy   ${fly(dk, { react: 0.3, sloppy: 1 })}`);
}
