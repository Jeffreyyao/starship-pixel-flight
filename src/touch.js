// On-screen controls for phones and tablets. They drive the same inputs the
// keyboard does, so the game logic doesn't know the difference:
//   left thumb:   THRUST (hold: the engines light and open up; let go: they close),
//                 with ⏩ warp just above it while it can be used
//   right thumb:  slide ⟷ anywhere on the play field to steer (main.js follows the
//                 pointer), with pause · camera · day/night · restart · menu in the corner
// Each button tracks its own pointer, so one thumb can hold the thrust while
// the other steers.

const CSS = `
.touch, .touch body { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; overscroll-behavior: none; }
.tc { position: fixed; inset: 0; z-index: 6; pointer-events: none; font: 700 22px/1 ui-monospace, Menlo, monospace; }
.tc button { pointer-events: auto; touch-action: none; -webkit-tap-highlight-color: transparent; font: inherit; color: #fff5d6; cursor: pointer;
  background: rgba(14, 20, 40, .72); border: 2px solid #56617f; box-shadow: 3px 3px 0 #000; padding: 0; display: grid; place-items: center; }
.tc button.on { background: #ec661e; border-color: #ffd674; color: #1a0a06; box-shadow: 1px 1px 0 #000; transform: translate(2px, 2px); }
.tc button:focus { outline: none; }

/* left thumb: the thrust button, its fill rising with the throttle so the thumb sees how hard it's pushing */
.tc .big { position: absolute; left: calc(14px + env(safe-area-inset-left)); bottom: calc(20px + env(safe-area-inset-bottom));
  width: 100px; height: 100px; border-radius: 50%; overflow: hidden; font-size: 13px; letter-spacing: .1em; }
.tc .big i { position: absolute; left: 0; right: 0; bottom: 0; height: 0; background: #ec661e; }
.tc .big span { position: relative; text-shadow: 2px 2px 0 #000; }
.tc .big.on { background: rgba(30, 37, 66, .85); color: #fff5d6; }
.tc .warp { position: absolute; left: calc(14px + env(safe-area-inset-left)); bottom: calc(132px + env(safe-area-inset-bottom)); width: 100px; height: 40px; font-size: 13px; }

/* right thumb: slides (anywhere on the field) to steer; the label lights up while it does.
   The small buttons sit in the corner beside it; on a narrow phone they wrap rather than crowd the thrust button */
.tc .side { position: absolute; right: calc(12px + env(safe-area-inset-right)); bottom: calc(14px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; align-items: flex-end; gap: 12px; }
.tc .tilt { padding: 9px 14px; color: #fff5d6; background: rgba(14, 20, 40, .5); border: 2px dashed #56617f; font-size: 13px; letter-spacing: .1em; white-space: nowrap; }
.tc .tilt.on { color: #1a0a06; background: #ffd674; border-color: #ffd674; }
.tc .small { width: 42px; height: 40px; font-size: 13px; }
.tc .mid { display: flex; flex-wrap: wrap-reverse; justify-content: flex-end; gap: 5px; max-width: calc(100vw - 140px - env(safe-area-inset-left) - env(safe-area-inset-right)); }
.tc-hide { display: none !important; }

/* make room for the thumbs: radar to the top left, hints above the controls */
.touch .sg-radar { top: calc(8px + env(safe-area-inset-top)); bottom: auto; left: calc(8px + env(safe-area-inset-left)); padding: 4px; }
.touch .sg-radar small { display: none; }
.touch .sg-radar canvas { width: 150px !important; height: 90px !important; }
.touch .sg-tel { top: calc(8px + env(safe-area-inset-top)); right: calc(8px + env(safe-area-inset-right)); }
.touch .sg-hint { top: auto; bottom: calc(150px + env(safe-area-inset-bottom)); max-width: calc(100vw - 32px); font-size: 12px; }
.touch.ss-warp .sg-hint { bottom: calc(184px + env(safe-area-inset-bottom)); } /* clear of the warp button while it is showing */
/* a narrow phone: the small buttons have wrapped to two rows, and the radar would run into the telemetry */
@media (max-width: 364px) {
  .touch .sg-hint { bottom: calc(164px + env(safe-area-inset-bottom)); }
  .touch .sg-radar canvas { width: 132px !important; height: 80px !important; }
}
.touch .sg-keys { display: none; }
@media (orientation: landscape) and (max-height: 520px) {
  .touch .sg-hint, .touch.ss-warp .sg-hint { bottom: auto; top: calc(8px + env(safe-area-inset-top)); max-width: calc(100vw - 380px); }
  .touch .sg-tel { width: 168px; font-size: 10px; padding: 6px 8px; }
  .touch .sg-tel .bar { margin: 1px 0 3px; }
  .tc .side { bottom: calc(12px + env(safe-area-inset-bottom)); }
}
`;

export const isTouchDevice = () =>
  new URLSearchParams(location.search).get("touch") === "1" ||
  matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints || 0) > 0 && "ontouchstart" in window;

export function createTouchControls({ keys, onBurn, onPause, onCamera, onRestart, onMenu, onTime }) {
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.appendChild(st);

  const root = document.createElement("div");
  root.className = "tc tc-hide";
  root.innerHTML = `
    <div class="side">
      <div class="tilt">⟷&nbsp; SLIDE TO STEER</div>
      <div class="mid">
        <button class="small" data-a="pause" tabindex="-1" aria-label="pause">II</button>
        <button class="small" data-a="camera" tabindex="-1" aria-label="camera distance">CAM</button>
        <button class="small" data-a="time" tabindex="-1" aria-label="day or night">☾</button>
        <button class="small" data-a="restart" tabindex="-1" aria-label="restart">↺</button>
        <button class="small" data-a="menu" tabindex="-1" aria-label="menu">☰</button>
      </div>
    </div>
    <button class="warp" data-k="warp" tabindex="-1" aria-label="time warp">⏩ WARP</button>
    <button class="big" data-k="burn" tabindex="-1" aria-label="thrust: hold to burn"><i></i><span>THRUST</span></button>`;
  document.body.appendChild(root);

  // hold-to-press buttons: pressed while a pointer is down on them
  const held = [];
  for (const b of root.querySelectorAll("[data-k]")) {
    const k = b.dataset.k;
    const press = (e) => {
      e.preventDefault();
      keys[k] = true;
      if (k === "burn") onBurn?.(); // counts as a press even if the thumb is off again within the frame
      b.classList.add("on");
      try { b.setPointerCapture(e.pointerId); } catch {} // keeps the press if the thumb slides a little
      try { navigator.vibrate?.(8); } catch {}
    };
    const release = () => { keys[k] = false; b.classList.remove("on"); };
    b.addEventListener("pointerdown", press);
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, release);
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    held.push(release);
  }
  const actions = { pause: onPause, camera: onCamera, restart: onRestart, menu: onMenu, time: onTime };
  for (const b of root.querySelectorAll("[data-a]")) {
    // a tap, but only if the thumb is still on the button when it lifts: these
    // sit in the steering thumb's corner, and a slide that starts
    // here must not restart the flight
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      b.classList.add("on");
      const up = (ev) => {
        for (const name of ["pointerup", "pointercancel"]) window.removeEventListener(name, up);
        const r = b.getBoundingClientRect();
        if (ev.type === "pointerup" && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) actions[b.dataset.a]();
        b.classList.remove("on");
      };
      for (const name of ["pointerup", "pointercancel"]) window.addEventListener(name, up);
    });
    b.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  // no double-tap zoom or long-press menus anywhere in the game
  document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });
  document.addEventListener("gesturestart", (e) => e.preventDefault());

  const warp = root.querySelector(".warp"), fill = root.querySelector(".big i"), tilt = root.querySelector(".tilt");
  return {
    show(on) {
      root.classList.toggle("tc-hide", !on);
      // the thrust button may still be under a thumb as the result comes up
      if (!on) { for (const r of held) r(); for (const b of root.querySelectorAll(".on")) b.classList.remove("on"); }
      if (!on) document.documentElement.classList.remove("ss-warp");
    },
    // while the computer flies, the thrust button and the steering label go away
    setAuto(on) { for (const e of [fill.parentNode, tilt]) e.classList.toggle("tc-hide", !!on); },
    // the throttle (0..1), as the fill inside the thrust button
    setThr(level) { fill.style.height = `${Math.round(level * 100)}%`; },
    // lights the "slide to steer" label while steering
    setSteer(on) { tilt.classList.toggle("on", !!on); },
    // the warp button only appears while it can be used; the hint steps up clear of it
    setWarp(on) { warp.classList.toggle("tc-hide", !on); document.documentElement.classList.toggle("ss-warp", !!on); },
    setTime(name) { root.querySelector('[data-a="time"]').textContent = name === "day" ? "☀" : "☾"; },
    setPaused(p) { root.querySelector('[data-a="pause"]').textContent = p ? "▶" : "II"; },
  };
}
