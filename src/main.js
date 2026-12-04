// Starship: Pixel Flight. A game on the pixel-art splat renderer.
//
// The ship, its flaps and legs, the tower, the
// chopstick arms, the pads and the high bay are SDF shapes sampled into
// surfels in the browser, each in its own three.js Group. Lighting, the
// engine plume, reentry plasma, steam and explosions are Spark modifiers.
//
// Two missions (src/physics.js): a catch from a 2.4 km belly-flop,
// and a hop from pad A to pad B. The menu plays the scripted catch from
// src/flight.js behind it.

import * as THREE from "three";
import { SparkRenderer, SplatMesh, dyno } from "@sparkjsdev/spark";
import { buildShip, buildSite, buildGround, buildBooster, BOOSTER_H, M, MAT_SCALE, COM_Y, ENGINES, CATCH, ARM_Y, ARM_TOP, TOWER_H, BUILDING, PAD_A, PAD_B, PAD_R, PAD_TOP, OLM_R, OLM_TOP, shoreAt, duneHeight } from "./model.js";
import { autopilot, boosterTank, boosterLeft, LIFTOFF_T, newOrbitGame, step as orbitStep, altOf, elements, guidePitch, reentryPitch, landingError, predictPath, handoff, attitude, local as orbitLocal, ORBIT_DIFF, ATMO, HANDOFF_ALT, MU } from "./orbit.js";
import { buildEarth, EARTH_R, KM } from "./earth.js";
import { flightState, T_CATCH, T_END, T_IGNITE, smooth, lerp } from "./flight.js";
import { MISSIONS, DIFFICULTY, newGame, step as physicsStep, shipPoints, stoppingDistance, vehOf, hangY, BOOSTER_RETURN, U } from "./physics.js";
import { newShatter, newShipWreck, stepShatter, shatterTransforms } from "./shatter.js";
import { createUI } from "./ui.js";
import { createTouchControls, isTouchDevice } from "./touch.js";
import { hexToRgb, mulberry32 } from "./engine/noise.js";
import { createPost } from "./engine/post.js";
import { showLoading, defaultPixel, portraitFit, viewportSize } from "./engine/screen.js";

THREE.ColorManagement.enabled = false;

// ---------------------------------------------------------------- themes
// Each colour ramp has a night and a day version. The shaders pick one with a
// single value (DAYV), so switching costs nothing; the pixel pass swaps the
// palette and sky to match.
const NIGHT_RAMPS = {
  steel: ["#0e1428", "#1d2542", "#333d5e", "#56617f", "#8590ab", "#b9c2d4", "#e8ecf3"],
  tile: ["#06070d", "#10121c", "#1c2030", "#2d3246"],
  tower: ["#0a0d1b", "#151a2d", "#242a43", "#38405d", "#59627f"],
  conc: ["#121625", "#22283a", "#383e53", "#585e73", "#80869a"],
  sand: ["#15121b", "#2a232d", "#463a3e", "#6a584f", "#917a66"],
  ocean: ["#040817", "#091830", "#112c55", "#1d4878", "#3d6fa3", "#8fb0d6"],
  warm: ["#5a1810", "#ac361a", "#ec661e", "#ffa238", "#ffd674", "#fff5d6"],
  red: ["#3e0d14", "#9c1f2a", "#ff4848"],
  grass: ["#0e1816", "#1b2b24", "#2c4234"],
  plasma: ["#4a1a5a", "#a2348a", "#ff66a6", "#ffc2dc"],
  cloud: ["#151a2d", "#242a43", "#38405d", "#59627f"],
};
const DAY_RAMPS = {
  steel: ["#2b3244", "#4b5569", "#6f7a90", "#9aa5b8", "#c3ccd8", "#e4e9ef", "#ffffff"],
  tile: ["#0b0c12", "#171a24", "#262a38", "#3a4054"],
  tower: ["#232a38", "#363f52", "#4f5a6e", "#6f7a90", "#959fb3"],
  conc: ["#55575d", "#76787d", "#9a9b9e", "#bdbdbc", "#dcdad4"],
  sand: ["#7a6248", "#9c805d", "#bd9f75", "#d9bf90", "#eedcb3"],
  ocean: ["#0a3150", "#0f4a74", "#176894", "#2689b5", "#4fb0d1", "#a9e2e8"],
  warm: NIGHT_RAMPS.warm,
  red: NIGHT_RAMPS.red,
  grass: ["#44532a", "#5d7038", "#7c9149"],
  plasma: NIGHT_RAMPS.plasma,
  cloud: ["#9aa5b8", "#c3ccd8", "#e4e9ef", "#ffffff"],
};
const norm3 = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const THEMES = {
  night: { label: "NIGHT", ramps: NIGHT_RAMPS, sky: ["#1a2850", "#121d40", "#0c1532", "#081024", "#060a1a"], fog: "#121c3d", key: norm3([-0.45, 0.55, 0.7]), disc: "#f4f2ea" },
  day: { label: "DAY", ramps: DAY_RAMPS, sky: ["#d6e7f0", "#b6d6ec", "#93c1e7", "#70a7dd", "#5089cc"], fog: "#c8ddeb", key: norm3([-0.6, 0.62, 0.5]), disc: "#fff6dc" },
};
// the planet from orbit, and the space palette (the ship keeps its night colours)
const EARTH_RAMPS = {
  eocean: ["#06142e", "#0b2a55", "#124487", "#1f64b0", "#3f8bd0", "#8cc4ea"],
  eland: ["#16301a", "#24502a", "#3a7034", "#5a8f3e"],
  edesert: ["#6b5434", "#9c7c4a", "#c9a86a"],
  eice: ["#9fb3c8", "#cfdbe6", "#f4f8fb"],
  enight: ["#03050c", "#070c1c", "#0d1630"],
  erock: ["#4a4038", "#6e6252"],
};
const SPACE_BG = "#020309";
const SPACE_HAZE = "#0b1430"; // what the ground's haze fades to, high up
const ATMO_GLOW = ["#2a5aa8", "#4f8fe0", "#9cc8f0"];
const SPACE_PALETTE = [SPACE_BG, ...Object.values(EARTH_RAMPS).flat(), ...["steel", "tile", "tower", "warm", "red", "plasma"].flatMap((k) => NIGHT_RAMPS[k]), "#f4f2ea", "#fff6dc"];
const BEAM = "#4fd0b0";
const GLOW = ["#5a4024", "#33291e", "#232a48", "#6a3a22", "#2f7a6a", BEAM, "#f3e2b0"]; // colours only halos, beams and the sky may take
const surfacePalette = (th) => [...new Set([...Object.values(th.ramps).flat(), th.disc])];
let themeName = "night";
const isDay = () => themeName === "day";

const params = new URLSearchParams(location.search);
const dpr = Math.min(window.devicePixelRatio || 1, 2);
const state = {
  pixel: Number(params.get("px")) || 0, quant: params.get("quant") !== "0", dither: 0, idle: false, crisp: true,
  ss: params.get("ss") === "0" ? 1 : 2, outline: params.get("outline") !== "0",
};

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(dpr);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 320);
const spark = new SparkRenderer({ renderer, falloff: 0, maxStdDev: 1.5, blurAmount: 0, preBlurAmount: 0.3 });
scene.add(spark);

const rt = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType });
const post = createPost();
post.setOutline(state.outline);

// ---------------------------------------------------------------- shading
const uTime = dyno.dynoFloat(0);
const uCam = dyno.dynoVec3(new THREE.Vector3());
const uEng = dyno.dynoVec3(new THREE.Vector3(0, -50, 0)); // engine (or fireball) light position, world
const uFx = dyno.dynoVec4(new THREE.Vector4()); // engine light, throttle, steam, plasma
const uFog = dyno.dynoVec2(new THREE.Vector2(10, 50));
const uAux = dyno.dynoVec4(new THREE.Vector4(0, CATCH[2], -1, 0)); // steam x, steam z, explosion age (<0 none), day (0/1)
const uBoom = dyno.dynoVec3(new THREE.Vector3()); // explosion centre
const uEx = dyno.dynoVec4(new THREE.Vector4(0, 1, 0, 0)); // sun direction (in space), booster throttle
const uSpace = dyno.dynoFloat(0); // 0..1: how far the haze has faded into space on the way up
const uPlume = dyno.dynoVec4(new THREE.Vector4()); // nozzle gimbal, wake bend, ignition surge, vacuum expansion
const uJet = dyno.dynoVec2(new THREE.Vector2()); // integrated exhaust phase, lateral roll bend

const glslRamp = (name, hexes) => `
vec3 ${name}(float l) {
  const vec3 c[${hexes.length}] = vec3[${hexes.length}](${hexes.map((h) => `vec3(${hexToRgb(h).map((v) => v.toFixed(4)).join(",")})`).join(",")});
  l = clamp(l, 0.0, 1.0) * ${(hexes.length - 1).toFixed(1)};
  int i = int(floor(l));
  return mix(c[i], c[min(i + 1, ${hexes.length - 1})], fract(l));
}`;
const vec3s = (hex) => `vec3(${hexToRgb(hex).map((v) => v.toFixed(4)).join(",")})`;
const vec3n = (v) => `vec3(${v.map((x) => x.toFixed(4)).join(",")})`;
const GLOBALS = `
float ss_hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec4 ss_hash41(float p) {
  vec4 p4 = fract(vec4(p) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
${Object.keys(NIGHT_RAMPS).map((k) => `${glslRamp(`ss_${k}_n`, NIGHT_RAMPS[k])}\n${glslRamp(`ss_${k}_d`, DAY_RAMPS[k])}\n#define ss_${k}(l) (DAYV > 0.5 ? ss_${k}_d(l) : ss_${k}_n(l))`).join("\n")}
// the haze colour, darkening into space as the ship climbs (SPV)
#define SS_FOG mix(DAYV > 0.5 ? ${vec3s(THEMES.day.fog)} : ${vec3s(THEMES.night.fog)}, ${vec3s(SPACE_HAZE)}, SPV)
#define SS_BG SS_FOG
#define SS_KEY (DAYV > 0.5 ? ${vec3n(THEMES.day.key)} : ${vec3n(THEMES.night.key)})
${Object.entries(EARTH_RAMPS).map(([k, v]) => glslRamp(`ss_${k}`, v)).join("\n")}
// the coastline (scene units), as in model.js
float ss_shore(float x) { return 3.4 + 0.35 * sin(x * 0.55) + 0.2 * sin(x * 1.7 + 1.0); }
const vec3 SS_ENG[3] = vec3[3](${ENGINES.map(([x, z]) => `vec3(${x.toFixed(4)}, 0.0, ${z.toFixed(4)})`).join(",")});`;

// extra: { name: [glsl type, dyno value] } for inputs only one modifier uses
function fx(body, extra = {}) {
  const ex = Object.entries(extra);
  return dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const d = new dyno.Dyno({
      inTypes: { gsplat: dyno.Gsplat, t: "float", cam: "vec3", eng: "vec3", fx: "vec4", fog: "vec2", aux: "vec4", boom: "vec3", ex: "vec4", sp: "float", ...Object.fromEntries(ex.map(([k, [t]]) => [k, t])) },
      outTypes: { gsplat: dyno.Gsplat },
      inputs: { gsplat, t: uTime, cam: uCam, eng: uEng, fx: uFx, fog: uFog, aux: uAux, boom: uBoom, ex: uEx, sp: uSpace, ...Object.fromEntries(ex.map(([k, [, v]]) => [k, v])) },
      globals: () => [GLOBALS],
      statements: ({ inputs, outputs }) => [`${outputs.gsplat} = ${inputs.gsplat};`, `{ float DAYV = ${inputs.aux}.w; float SPV = ${inputs.sp};`, body(inputs, outputs.gsplat), "}"],
    });
    return { gsplat: d.outputs.gsplat };
  });
}

// World-space lighting. rgba carries (material/16, painted detail, baked AO).
const shadeFx = () =>
  fx((i, g) => `{
    vec3 n = quatVec(${g}.quaternion, vec3(0.0, 0.0, 1.0));
    vec3 p = ${g}.center;
    int m = int(floor(${g}.rgba.r * ${MAT_SCALE.toFixed(1)} + 0.5));
    float det = ${g}.rgba.g, ao = ${g}.rgba.b, t = ${i.t};
    float engk = ${i.fx}.x, thr = max(${i.fx}.y, ${i.ex}.w), plasma = ${i.fx}.w;

    bool day = DAYV > 0.5;
    vec3 key = SS_KEY;
    vec3 V = normalize(${i.cam} - p);

    // moonlight (or sunlight) from over the sea, some sky from above
    float ndl = dot(n, key);
    float l = (day ? 0.3 : 0.14) + (day ? 0.66 : 0.72) * clamp(ndl * 0.75 + 0.25, 0.0, 1.0);
    l *= mix(0.45, 1.0, ao);
    l += (day ? 0.1 : 0.07) * max(n.y, 0.0) + (det - 0.5) * 0.5;

    // the engines (or a fireball) light everything around them
    vec3 lv = ${i.eng} - p;
    float ld = length(lv);
    float lw = engk * (max(dot(n, lv / ld), 0.0) * 0.9 + 0.1) / (1.0 + ld * ld * 1.1) * (day ? 0.45 : 1.0);
    // floodlights on the tower face (night only)
    vec3 fv = vec3(0.0, 1.1, 0.55) - p;
    float fd = length(fv);
    float fw = day ? 0.0 : 0.4 * max(dot(n, fv / fd), 0.0) / (1.0 + fd * fd * 1.6);

    vec3 col;
    bool lit = true;
    if (m == ${M.steel} || m == ${M.pin}) col = ss_steel(l * 1.0 + 0.1);
    else if (m == ${M.tile}) { col = ss_tile(l * 0.8); col += vec3(1.0, 0.3, 0.6) * plasma * 0.55 * max(-n.y, 0.0); }
    else if (m == ${M.dark}) col = ss_tile(l * 0.25);
    else if (m == ${M.bell}) col = mix(ss_steel(l * 0.6), ss_warm(0.45 + 0.5 * det), thr * det * 0.9);
    else if (m == ${M.tower}) col = ss_tower(l * 0.9);
    else if (m == ${M.rail}) col = ss_steel(l * 0.85);
    else if (m == ${M.concrete}) col = ss_conc(l * 0.85);
    else if (m == ${M.grass}) col = ss_grass(l * 0.95);
    else if (m == ${M.tank}) col = ss_steel(l * 0.9 + 0.08);
    else if (m == ${M.paint}) col = ss_warm(0.3 + l * 0.42);
    else if (m == ${M.sand}) {
      float sd = p.z - ss_shore(p.x); // < 0 on land
      col = ss_sand(l * 0.85 + (day ? 0.05 : 0.0));
      if (sd > -0.34) {
        // wet sand: darker, and shiny where it catches the light
        col = ss_sand(l * 0.55);
        if (pow(max(dot(reflect(-V, n), key), 0.0), 20.0) > 0.5 + 0.3 * det) col = ss_ocean(0.86);
        // thin sheets of water run up the beach and drain back
        if (sd + 0.2 + 0.13 * sin(t * 0.8 + p.x * 1.3) > 0.0) col = ss_ocean(0.66 + 0.12 * sin(p.x * 9.0 + t * 2.0));
      }
    }
    else if (m == ${M.ocean}) {
      float sd = p.z - ss_shore(p.x); // > 0 out to sea
      float depth = sqrt(clamp(sd / 8.0, 0.0, 1.0));
      // a long swell over everything; each splat tips its normal a little,
      // so the light breaks into glitter
      float a1 = p.x * 1.7 + p.z * 0.9 - t * 0.7, a2 = p.x * 0.6 - p.z * 2.3 + t * 0.5;
      float sw = 0.5 * sin(a1) + 0.5 * sin(a2);
      vec3 wn = normalize(vec3(0.14 * cos(a1) + 0.05 * cos(a2) + (det - 0.5) * 0.4, 1.0,
                               0.08 * cos(a1) - 0.12 * cos(a2) + (fract(det * 7.13) - 0.5) * 0.4));
      col = ss_ocean(mix(0.64, 0.2, depth) + 0.07 * sw + (day ? 0.06 : 0.0));
      // a glitter path towards the moon or the sun
      float spec = pow(max(dot(reflect(-V, wn), key), 0.0), day ? 80.0 : 50.0);
      if (spec > 0.4) col = ss_ocean(1.0);
      else if (spec > 0.13) col = ss_ocean(0.84);
      // breakers roll in towards the beach and foam as they go
      float roll = sin(sd * 5.5 - t * 1.3 + 1.6 * sin(p.x * 0.7));
      float shoal = 1.0 - smoothstep(0.3, 2.8, sd);
      if (roll > 0.93 - 0.08 * shoal && shoal > 0.05) col = ss_ocean(shoal > 0.5 ? 1.0 : 0.84);
      // the surf line, moving up and down the sand
      if (sd < 0.1 + 0.07 * sin(t * 0.8 + p.x * 1.3)) col = ss_ocean(det > 0.45 ? 1.0 : 0.84);
      lw *= 0.6;
    }
    else if (m == ${M.lamp}) { col = ss_warm(day ? 0.7 : 0.86 + 0.03 * sin(t * 13.0 + p.y * 9.0)); lit = false; }
    else { col = ss_red(fract(t * 0.7 + p.y * 0.3) < 0.5 ? 1.0 : 0.15); lit = false; }
    if (lit) col += vec3(1.0, 0.56, 0.22) * lw * 1.4 + vec3(1.0, 0.82, 0.55) * fw * 0.5;
    float fogk = smoothstep(${i.fog}.x, ${i.fog}.y, length(p - ${i.cam}));
    col = mix(col, SS_BG, fogk * (lit ? 0.9 : 0.5));
    ${g}.rgba = vec4(col, 1.0);
  }`);

// The ship's plume: three sea-level Raptors whose length, width, shock diamonds
// and colour shift with thrust, gimballing at the bells and dragging in a
// curved arc behind turns, tilt and crosswind (ship space).
const plumeFx = () =>
  fx((i, g) => `{
    float id = float(${g}.index), thr = ${i.fx}.y, t = ${i.t};
    float gimbal = ${i.plm}.x, bend = ${i.plm}.y, surge = ${i.plm}.z, vac = ${i.plm}.w;
    float jp = ${i.jet}.x, bendX = ${i.jet}.y;
    if (thr < 0.015) { ${g}.scales = vec3(0.0); ${g}.rgba = vec4(0.0); }
    else {
      vec4 r = ss_hash41(id + 3.0);
      vec3 e = SS_ENG[int(mod(id, 3.0))];
      float p01 = clamp((thr - 0.35) / 0.65, 0.0, 1.0); // 0 at min throttle .. 1 at full thrust
      float spool = clamp(thr / 0.4, 0.0, 1.0); // < 1 while lighting or shutting down
      bool spark = id >= 780.0;
      float c = fract(jp * (spark ? 1.35 : 0.82 + 0.36 * r.x) + r.y);

      // length grows nonlinearly with thrust, flares on ignition, flickers more when low
      float flick = 1.0 + (0.16 - 0.07 * p01) * sin(t * 39.0 + r.z * 6.28) + 0.06 * sin(t * 67.0 + id);
      float baseLen = (0.26 + 1.02 * pow(thr, 1.25) + 0.24 * vac * thr + 0.22 * max(surge, 0.0)) * flick;
      float len = baseLen * (spark ? 1.28 : 1.0);

      // Mach shock diamonds: tighter at low throttle, crisp at full thrust, fading in vacuum
      float shock = sin(c * (3.2 + 3.6 * p01) * 6.2832 - 0.5) * (1.0 - c) * (0.3 + 0.7 * p01) * (1.0 - 0.8 * vac) * spool;

      // three slender needles at low thrust; wide braided column at full thrust / in vacuum
      float merge = mix(1.0, 0.52, c * p01);
      float coneW = mix(0.013 + 0.025 * c, 0.019 + (0.068 + 0.11 * vac + 0.036 * max(surge, 0.0)) * pow(c, 0.78), p01) * (0.45 + 0.55 * spool);
      coneW *= 1.0 - 0.18 * shock * (1.0 - r.w * 0.4);
      float a = r.z * 6.2832, rad = coneW * (spark ? 0.35 + 0.9 * r.w : sqrt(r.w));

      // curved spine: gimbal angle at the bell + downstream drag (outer sheath trails more)
      float s = c * len;
      float k = bend * (spark ? 1.28 : 0.78 + 0.54 * r.w);
      float a0 = gimbal, a1 = a0 + k * s;
      float dy = abs(k) < 1e-3 ? -s * cos(a0) : -(sin(a1) - sin(a0)) / k;
      float dz = abs(k) < 1e-3 ? s * sin(a0) + 0.5 * k * s * s : -(cos(a1) - cos(a0)) / k;
      float dx = 0.5 * bendX * s * s;
      vec3 N = vec3(0.0, sin(a1), cos(a1));
      float whip = (0.006 + 0.026 * c * c) * (0.45 + 0.9 * abs(bend) + (1.0 - p01) * 0.5) * sin(jp * 3.6 - c * 10.0 + r.z * 6.28);
      vec3 p = e * merge + vec3(dx + cos(a) * rad, -0.008 + dy, dz) + N * (sin(a) * rad + whip);

      // colour: warm amber/red when throttled low; white-gold core + Mach diamonds
      // + faint violet methalox sheath at high power
      float core = 1.0 - sqrt(r.w);
      float maxC = spark ? 0.55 + 0.45 * p01 : 1.0 - (0.58 - 0.16 * p01) * r.x;
      float keep = step(c, maxC) * step(0.015, thr);
      float heat = (0.50 + 0.54 * pow(thr, 0.85) + 0.18 * max(surge, 0.0)) * (1.0 - c * (1.14 - 0.26 * p01))
                 + 0.22 * core * (1.0 - c * 0.6) + 0.18 * shock;
      vec3 col = ss_warm(clamp(heat, 0.0, 1.0));
      col = mix(col, ss_plasma(0.62 + 0.35 * core), p01 * (1.0 - core) * smoothstep(0.42, 0.04, c) * (1.0 - 0.5 * vac) * 0.40);

      float taper = smoothstep(maxC + 0.08, maxC * 0.45, c);
      float sc = spark
        ? (0.007 + 0.008 * r.x) * (0.5 + 0.5 * spool)
        : (0.009 + (0.014 + 0.016 * p01 + 0.014 * vac) * c) * (0.55 + 0.45 * spool) * (0.65 + 0.35 * taper);
      ${g}.center = p;
      ${g}.scales = vec3(sc * keep);
      ${g}.rgba = vec4(col, keep);
    }
  }`, { plm: ["vec4", uPlume], jet: ["vec2", uJet] });

// Reentry plasma flowing around the belly (ship space).
const plasmaFx = () =>
  fx((i, g) => `{
    float id = float(${g}.index), pl = ${i.fx}.w, t = ${i.t};
    vec4 r = ss_hash41(id + 11.0);
    float c = fract(t * 1.8 * (0.7 + 0.6 * r.x) + r.y);
    float side = r.z < 0.5 ? -1.0 : 1.0;
    float th = -1.5708 + side * c * 2.3;
    float rad = 0.2 + 0.03 * r.w + 0.06 * c;
    ${g}.center = vec3(cos(th) * rad, 0.08 + r.w * 1.82, sin(th) * rad - 0.02);
    ${g}.scales = vec3(0.012 + 0.012 * (1.0 - c));
    float keep = step(r.x * 0.9 + c * 0.5, pl * 1.2) * step(0.01, pl);
    ${g}.rgba = vec4(ss_plasma(1.0 - c * 0.9), keep);
    if (keep < 0.5) ${g}.scales = vec3(0.0);
  }`);

// Steam and dust thrown out across the ground under the engines (world space).
const steamFx = () =>
  fx((i, g) => `{
    float id = float(${g}.index), dust = ${i.fx}.z, engk = ${i.fx}.x, t = ${i.t};
    vec4 r = ss_hash41(id + 7.0);
    float c = fract(t * 0.32 * (0.7 + 0.6 * r.x) + r.y);
    float a = r.z * 6.2832, rad = 0.2 + c * (1.4 + 1.3 * r.x);
    vec3 p = vec3(${i.aux}.x + cos(a) * rad, 0.04 + c * (0.12 + 0.55 * r.w) * (0.4 + c), ${i.aux}.y + sin(a) * rad);
    ${g}.center = p;
    ${g}.scales = vec3(0.025 + 0.075 * c);
    float keep = step(r.w * 0.85 + c * 0.25, dust) * step(0.01, dust);
    vec3 col = mix(ss_conc(0.95 - 0.55 * c), ss_warm(0.55 - 0.2 * c), clamp(engk * 1.4 * (1.0 - c), 0.0, 1.0));
    col = mix(col, SS_BG, smoothstep(${i.fog}.x, ${i.fog}.y, length(p - ${i.cam})) * 0.85);
    ${g}.rgba = vec4(col, keep);
    if (keep < 0.5) ${g}.scales = vec3(0.0);
  }`);

// A crash: ballistic sparks, a ground blast ring, a multi-lobe methalox
// fireball that rises and thins into lit steam/smoke, and wisps off the wreck.
const boomFx = () =>
  fx((i, g) => `{
    float id = float(${g}.index), age = ${i.aux}.z;
    if (age < 0.0) { ${g}.scales = vec3(0.0); ${g}.rgba = vec4(0.0); }
    else {
      vec4 r = ss_hash41(id + 23.0);
      bool inSpace = ${i.fog}.x > 1000.0;
      if (id < 220.0) {
        // glowing embers flung out on ballistic arcs, bouncing once on the ground
        vec3 dir = normalize(vec3(r.x - 0.5, 0.2 + 0.95 * r.y, r.z - 0.5));
        float sp = 1.4 + 3.4 * r.w, grav = inSpace ? 0.0 : 2.5;
        float life = 0.55 + 1.55 * fract(r.x * 3.7 + r.z);
        vec3 v0 = dir * sp;
        vec3 p = ${i.boom} + v0 * age - vec3(0.0, 0.5 * grav * age * age, 0.0);
        if (!inSpace && p.y < 0.02 && grav > 0.0) {
          float tb = (v0.y + sqrt(max(0.0, v0.y * v0.y + 2.0 * grav * max(0.0, ${i.boom}.y - 0.02)))) / grav;
          float dt2 = max(0.0, age - tb), vyB = (grav * tb - v0.y) * 0.32;
          p = vec3(${i.boom}.x, 0.02, ${i.boom}.z) + vec3(v0.x, 0.0, v0.z) * (tb + dt2 * 0.55) + vec3(0.0, max(0.0, vyB * dt2 - 0.5 * grav * dt2 * dt2), 0.0);
        }
        float heat = clamp(1.0 - age / life, 0.0, 1.0), keep = step(age, life);
        ${g}.center = p;
        ${g}.scales = vec3((0.011 + 0.013 * r.y) * (0.4 + 0.6 * heat) * keep);
        ${g}.rgba = vec4(ss_warm(0.2 + 0.8 * heat), keep);
      } else if (id < 420.0) {
        // shockwave dust ring across the pad/dunes (or sea spray over the Gulf)
        float nearGround = inSpace ? 0.0 : 1.0 - smoothstep(0.6, 1.8, ${i.boom}.y);
        float a = r.z * 6.2832, rad = 0.18 + (1.15 + 1.65 * r.w) * (1.0 - exp(-age * 3.1));
        float lift = (0.04 + 0.24 * r.y) * (1.0 - exp(-age * 4.0)) + age * 0.09 * r.x;
        vec3 p = vec3(${i.boom}.x + cos(a) * rad, lift, ${i.boom}.z + sin(a) * rad);
        float life = 1.0 + 1.25 * r.x, fade = smoothstep(life, life - 0.55, age) * nearGround;
        bool sea = p.z > ss_shore(p.x);
        vec3 col = sea ? ss_ocean(0.74 + 0.26 * r.y) : mix(ss_conc(0.48 + 0.42 * r.y), ss_warm(0.55), exp(-age * 2.4) * (1.0 - 0.55 * r.w));
        col = mix(col, SS_BG, smoothstep(${i.fog}.x, ${i.fog}.y, length(p - ${i.cam})) * 0.85);
        float keep = step(0.05, fade);
        ${g}.center = p;
        ${g}.scales = vec3((0.024 + 0.048 * r.y) * fade * keep);
        ${g}.rgba = vec4(col, fade * 0.82 * keep);
      } else if (id < 945.0) {
        // lobed fireball that rises off the ground and cools into lit grey steam/smoke
        float lobe = floor(mod(id, 7.0));
        vec4 lr = ss_hash41(lobe * 13.0 + 5.0);
        vec3 ldir = normalize(vec3(lr.x - 0.5, 0.15 + 0.75 * lr.y, lr.z - 0.5));
        vec3 jdir = normalize(vec3(r.x - 0.5, r.y - 0.35, r.z - 0.5) + 1e-3);
        vec3 dir = normalize(ldir * 0.62 + jdir * 0.65);
        float shell = pow(r.w, 0.55), expand = 1.0 - exp(-age * 4.2);
        float reach = (0.14 + (0.68 + 0.42 * lr.w) * shell) * expand;
        float rise = inSpace ? 0.0 : age * (0.52 + 0.38 * lr.y + 0.22 * r.y) + age * age * 0.1;
        vec3 base = ${i.boom} + vec3(0.0, inSpace ? 0.0 : max(0.0, 0.18 - ${i.boom}.y), 0.0);
        vec3 p = base + dir * reach + vec3(sin(age * 1.4 + lobe) * 0.06 * age, rise, cos(age * 1.2 + lobe) * 0.06 * age);
        if (!inSpace) p.y = max(p.y, 0.05 + 0.25 * min(age, 1.5));
        float temp = clamp(1.18 - age * 0.92 - shell * 0.52 + 0.16 * lr.x, 0.0, 1.0);
        float keyL = clamp(dot(dir, SS_KEY) * 0.5 + 0.5, 0.0, 1.0);
        vec3 smoke = mix(ss_conc(0.44 + 0.48 * keyL), ss_warm(0.42), exp(-age * 1.6) * (1.0 - shell * 0.5) * 0.55);
        vec3 col = mix(smoke, ss_warm(0.12 + 0.88 * temp), smoothstep(0.0, 0.28, temp));
        col = mix(col, SS_BG, smoothstep(${i.fog}.x, ${i.fog}.y, length(p - ${i.cam})) * 0.8);
        float life = (inSpace ? 1.1 : 1.35) + (inSpace ? 0.9 : 1.85) * fract(r.z * 2.3 + r.x);
        float fade = smoothstep(life, life - 0.65, age), fireA = smoothstep(0.05, 0.25, temp);
        float keep = step(0.03, fade);
        ${g}.center = p;
        ${g}.scales = vec3((0.028 + 0.052 * r.x) * (0.55 + 0.55 * expand) * fade * keep);
        ${g}.rgba = vec4(col, mix(0.68 * fade, 1.0, fireA * fade) * keep);
      } else {
        // thin wisps curling up from the scorched wreck after the blast clears
        bool wet = ${i.boom}.z > ss_shore(${i.boom}.x);
        float on = (!inSpace && !wet && age > 0.6 && age < 14.0) ? smoothstep(14.0, 9.0, age) * smoothstep(0.6, 1.4, age) : 0.0;
        float c = fract(age * (0.28 + 0.14 * r.x) + r.y), a = r.z * 6.2832;
        float rad = (0.12 + 0.65 * r.w) * (0.4 + 0.6 * c);
        vec3 p = vec3(${i.boom}.x + cos(a) * rad + c * 0.22, 0.08 + c * (1.1 + 0.7 * r.x), ${i.boom}.z + sin(a) * rad);
        vec3 col = mix(ss_conc(0.52 + 0.36 * (1.0 - c)), ss_warm(0.45), exp(-age * 0.9) * (1.0 - c) * 0.6);
        col = mix(col, SS_BG, smoothstep(${i.fog}.x, ${i.fog}.y, length(p - ${i.cam})) * 0.85);
        float w = sin(c * 3.1416) * on;
        ${g}.center = p;
        ${g}.scales = vec3((0.016 + 0.028 * c) * w);
        ${g}.rgba = vec4(col, 0.55 * w);
      }
    }
  }`);

// Clouds: each puff carries its shade in red; the theme picks the colours.
const cloudFx = () =>
  fx((i, g) => `{
    vec3 col = ss_cloud(${g}.rgba.r);
    col = mix(col, SS_FOG, smoothstep(${i.fog}.x, ${i.fog}.y * 1.6, length(${g}.center - ${i.cam})) * 0.7);
    ${g}.rgba = vec4(col, 1.0);
  }`);

// Halos fade and shift with the engine plume, or pulse gently (lamps).
const haloFx = (engine) =>
  fx((i, g) => engine
    ? `{
        float thr = ${i.fx}.y, d = 0.16 + 0.24 * thr, a = ${i.plm}.x + ${i.plm}.y * d * 0.5;
        ${g}.center = vec3(0.0, -d * cos(a), d * sin(a));
        ${g}.rgba.a *= step(0.02, thr) * (0.55 + 0.45 * thr) * (0.85 + 0.15 * sin(${i.t} * 29.0 + float(${g}.index)));
        ${g}.scales *= 0.45 + 0.65 * thr + 0.2 * max(${i.plm}.z, 0.0);
      }`
    : `{ ${g}.rgba.a *= 0.9 + 0.1 * sin(${i.t} * 2.0 + float(${g}.index)); }`,
    engine ? { plm: ["vec4", uPlume] } : {});

// The target beam: rings that drift upwards so the column reads as a marker.
const beamFx = () =>
  fx((i, g) => `{
    float id = float(${g}.index);
    ${g}.center.y += mod(${i.t} * 0.6, 0.7);
    // fades out near the camera, so it marks the spot without blocking the view
    ${g}.rgba.a *= (0.85 + 0.15 * sin(${i.t} * 3.0 + id * 0.05)) * smoothstep(3.5, 8.0, length(${g}.center - ${i.cam}));
    // and never wraps around the ship itself (eng is just below its engines)
    float dy = ${g}.center.y - ${i.eng}.y;
    if (dy > -1.0 && dy < 3.0 && length(${g}.center.yz - ${i.eng}.yz) < 3.5) ${g}.rgba.a = 0.0;
  }`);

// The planet's surface, lit by the sun: oceans with a glint, land, deserts,
// ice; the night side goes dark with city lights; a warm band at sunset.
const earthFx = () =>
  fx((i, g) => `{
    vec3 p = ${g}.center, n = normalize(p), sun = normalize(${i.ex}.xyz), V = normalize(${i.cam} - p);
    int m = int(floor(${g}.rgba.r * ${MAT_SCALE.toFixed(1)} + 0.5));
    float det = ${g}.rgba.g, ndl = dot(n, sun);
    float lit = smoothstep(-0.05, 0.14, ndl), l = 0.3 + 0.7 * clamp(ndl, 0.0, 1.0);
    vec3 day;
    if (m == 0) { day = ss_eocean(0.2 + 0.45 * l - 0.22 * det); if (pow(max(dot(reflect(-V, n), sun), 0.0), 36.0) > 0.45) day = ss_eocean(1.0); }
    else if (m == 1) day = ss_eland(l * 0.85 + (det - 0.5) * 0.35);
    else if (m == 2) day = ss_edesert(l * 0.85 + (det - 0.5) * 0.3);
    else if (m == 3) day = ss_eice(0.3 + 0.7 * l);
    else day = ss_erock(l * 0.9);
    vec3 night = ss_enight(m == 0 ? 0.05 : 0.5);
    if ((m == 1 || m == 2) && det > 0.84) night = ss_warm(det > 0.92 ? 0.86 : 0.6); // city lights
    vec3 col = mix(night, day, lit);
    if (ndl > -0.04 && ndl < 0.09 && m != 3) col = mix(col, ss_warm(0.28 + 0.3 * l), 0.5);
    ${g}.rgba = vec4(col, 1.0);
  }`);
// clouds over the planet: bright by day, dark at night (density in red)
const earthCloudFx = () =>
  fx((i, g) => `{
    vec3 n = normalize(${g}.center);
    float ndl = dot(n, normalize(${i.ex}.xyz)), lit = smoothstep(-0.05, 0.14, ndl);
    vec3 col = mix(ss_enight(0.9), ss_eice(0.45 + 0.55 * clamp(ndl, 0.0, 1.0) - 0.3 * (1.0 - ${g}.rgba.r)), lit);
    ${g}.rgba = vec4(col, 1.0);
  }`);
// the atmosphere: a translucent shell kept only where it is seen edge-on
const atmoFx = () =>
  fx((i, g) => `{
    vec3 p = ${g}.center, n = normalize(p), V = normalize(${i.cam} - p);
    float rim = 1.0 - abs(dot(n, V)), day = smoothstep(-0.3, 0.3, dot(n, normalize(${i.ex}.xyz)));
    float a = 0.34 * smoothstep(0.6, 0.97, rim) * (0.3 + 0.7 * day);
    ${g}.rgba = vec4(mix(${vec3s(ATMO_GLOW[0])}, ${vec3s(ATMO_GLOW[2])}, day * rim), a);
  }`);
// Super Heavy's plume: 33 engines in three rings (inner 13 gimballing), scaling
// with thrust and curving with the booster's turns and slipstream.
const boosterPlumeFx = () =>
  fx((i, g) => `{
    float id = float(${g}.index), thr = ${i.ex}.w, t = ${i.t};
    float gimbal = ${i.plm}.x, bend = ${i.plm}.y, surge = ${i.plm}.z, vac = ${i.plm}.w;
    float jp = ${i.jet}.x;
    if (thr < 0.015) { ${g}.scales = vec3(0.0); ${g}.rgba = vec4(0.0); }
    else {
      vec4 r = ss_hash41(id + 31.0);
      float kId = mod(id, 33.0), rr, a;
      if (kId < 3.0) { rr = 0.03; a = kId * 2.094; } else if (kId < 13.0) { rr = 0.085; a = (kId - 3.0) * 0.628 + 0.3; } else { rr = 0.145; a = (kId - 13.0) * 0.314 + 0.1; }
      float p01 = clamp((thr - 0.35) / 0.65, 0.0, 1.0);
      float spool = clamp(thr / 0.4, 0.0, 1.0);
      bool spark = id >= 1240.0;
      float c = fract(jp * (spark ? 1.25 : 0.76 + 0.34 * r.x) + r.y);

      float flick = 1.0 + (0.15 - 0.06 * p01) * sin(t * 35.0 + r.z * 6.28);
      float len = (0.40 + 1.48 * pow(thr, 1.2) + 0.36 * vac * thr + 0.25 * max(surge, 0.0)) * flick * (spark ? 1.22 : 1.0);
      float shock = sin(c * (3.5 + 3.5 * p01) * 6.2832 - 0.5) * (1.0 - c) * (0.3 + 0.7 * p01) * (1.0 - 0.8 * vac) * spool;

      float b = r.z * 6.2832;
      float spread = mix(0.008 + 0.055 * c, 0.012 + (0.13 + 0.16 * vac + 0.04 * max(surge, 0.0)) * pow(c, 0.82), p01)
                   * (0.45 + 0.55 * spool) * (1.0 - 0.16 * shock) * (spark ? 0.5 + 0.8 * r.w : sqrt(r.w));
      float s = c * len;
      float a0 = kId < 13.0 ? gimbal : gimbal * 0.25;
      float kb = bend * (spark ? 1.15 : 0.72 + 0.48 * r.w) * 0.78;
      float a1 = a0 + kb * s;
      float dy = abs(kb) < 1e-3 ? -s * cos(a0) : -(sin(a1) - sin(a0)) / kb;
      float dz = abs(kb) < 1e-3 ? s * sin(a0) + 0.5 * kb * s * s : -(cos(a1) - cos(a0)) / kb;
      vec3 N = vec3(0.0, sin(a1), cos(a1));
      float whip = (0.008 + 0.03 * c * c) * (0.45 + 0.85 * abs(bend)) * sin(jp * 3.2 - c * 9.5 + r.z * 6.28);
      float neck = 1.0 - (0.35 + 0.25 * p01) * c;
      vec3 p = vec3(cos(a) * rr * neck + cos(b) * spread, -0.008 + dy, sin(a) * rr * neck + dz) + N * (sin(b) * spread + whip);

      float core = 1.0 - sqrt(r.w) * (0.5 + 0.5 * rr / 0.145);
      float maxC = spark ? 0.55 + 0.45 * p01 : 1.0 - (0.52 - 0.15 * p01) * r.x;
      float keep = step(c, maxC) * step(0.015, thr);
      float heat = (0.52 + 0.54 * pow(thr, 0.85) + 0.18 * max(surge, 0.0)) * (1.0 - c * (1.12 - 0.24 * p01))
                 + 0.2 * core * (1.0 - c * 0.6) + 0.16 * shock;
      vec3 col = ss_warm(clamp(heat, 0.0, 1.0));
      col = mix(col, ss_plasma(0.62 + 0.35 * core), p01 * (1.0 - core) * smoothstep(0.38, 0.04, c) * (1.0 - 0.5 * vac) * 0.36);

      float taper = smoothstep(maxC + 0.08, maxC * 0.45, c);
      float sc = spark ? 0.009 + 0.01 * r.x : (0.011 + (0.022 + 0.024 * p01 + 0.018 * vac) * c) * (0.55 + 0.45 * spool) * (0.65 + 0.35 * taper);
      ${g}.center = p;
      ${g}.scales = vec3(sc * keep);
      ${g}.rgba = vec4(col, keep);
    }
  }`, { plm: ["vec4", uPlume], jet: ["vec2", uJet] });

// A facility breaking where the ship hit it. Every surfel knows the member
// (column section, brace, slab) it belongs to, and each member has one rigid
// transform, which the CPU simulates as the structure breaks up
// (src/shatter.js): the joints near the impact give way, what stands above
// tips over and comes apart when it lands, and the members tumble to rest.
// Two tables per facility mesh, in its own space: one row per splat (member,
// and the member's rest centre xyz) and, per member, two texels in a column
// (where that centre is now; the rotation xyzw).
const MEMBER_W = 1024; // splats per row of the splat table
function makeShatter(def) {
  // (a fresh DataTexture is only uploaded once it has been flagged)
  const table = (data, w, h) => { const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType); t.internalFormat = "RGBA32F"; t.needsUpdate = true; return t; };
  const rows = Math.ceil(def.count / MEMBER_W), splats = new Float32Array(MEMBER_W * rows * 4); // padded to whole rows, or the upload is rejected
  for (let i = 0; i < def.count; i++) splats.set([def.member[i], ...def.members[def.member[i]].c], i * 4);
  const perSplat = table(splats, MEMBER_W, rows), members = table(new Float32Array(def.members.length * 8), 2, def.members.length);
  const on = dyno.dynoFloat(-1);
  const mod = fx((i, g) => `{
    if (${i.sOn} >= 0.0) {
      ivec2 s = ivec2(int(${g}.index) % ${MEMBER_W}, int(${g}.index) / ${MEMBER_W});
      vec4 a = texelFetch(${i.sS}, s, 0), m0 = texelFetch(${i.sM}, ivec2(0, int(a.x)), 0), q = texelFetch(${i.sM}, ivec2(1, int(a.x)), 0);
      ${g}.center = m0.xyz + quatVec(q, ${g}.center - a.yzw);
      ${g}.quaternion = quatQuat(q, ${g}.quaternion);
      ${g}.rgba.g = max(0.05, ${g}.rgba.g - m0.w * 0.24);
    }
  }`, { sOn: ["float", on], sS: ["sampler2D", dyno.dynoSampler2D(perSplat)], sM: ["sampler2D", dyno.dynoSampler2D(members)] });
  return { mod, on, perSplat, members, data: members.image.data, def };
}
// back to how it was built: every member where it started
function resetShatter(sh) {
  sh.on.value = -1;
  sh.def.members.forEach((m, k) => { sh.data.set([m.c[0], m.c[1], m.c[2], 0, 0, 0, 0, 1], k * 8); });
  sh.members.needsUpdate = true;
}

// ---------------------------------------------------------------- build
const Z = new THREE.Vector3(0, 0, 1);
function surfelMesh(def, modifier = shadeFx()) {
  const c = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Quaternion(), col = new THREE.Color(), sc = new THREE.Vector3();
  const mesh = new SplatMesh({
    constructSplats: (splats) => {
      for (let i = 0; i < def.count; i++) {
        c.fromArray(def.p, i * 3);
        if (def.n) q.setFromUnitVectors(Z, n.fromArray(def.n, i * 3).normalize());
        else q.setFromUnitVectors(Z, n.set(0, 1, 0));
        const h = def.size ? def.size[i] : def.h;
        sc.set(0.64 * h, 0.64 * h, 0.3 * h);
        col.setRGB(def.attr[i * 3] / MAT_SCALE, def.attr[i * 3 + 1], def.attr[i * 3 + 2]);
        splats.pushSplat(c, sc, q, 1, col);
      }
    },
  });
  mesh.worldModifier = modifier;
  mesh.updateGenerator();
  return mesh;
}
function pointMesh(n, put, modifier, opts = {}) {
  const c = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion(), col = new THREE.Color();
  const mesh = new SplatMesh({
    constructSplats: (sp) => {
      for (let k = 0; k < n; k++) {
        const o = put(k);
        c.fromArray(o.p);
        s.setScalar(o.s);
        col.set(o.c || "#ffffff");
        sp.pushSplat(c, s, q, o.a ?? 1, col);
      }
    },
  });
  if (modifier) mesh[opts.world ? "worldModifier" : "objectModifier"] = modifier;
  // particles are moved by their shader, so their bounds say nothing: never cull them
  mesh.frustumCulled = false;
  mesh.updateGenerator();
  return mesh;
}
// three nested translucent discs: the pixel pass turns them into a dotted halo
const halo = (list, p, r, col) => { for (const [k, a] of [[1, 0.31], [0.55, 0.38], [0.28, 0.5]]) list.push({ p, s: r * k, c: col, a }); };

const groups = {};
const partDefs = {};
const meshes = [];
const beams = {};
let skyGroup, nightSky, daySky, siteGroup, spaceGroup;
const shatters = {};
let total = 0;
const partMeshes = {};
function addPart(def, parentObj) {
  const group = new THREE.Group();
  group.position.fromArray(def.pos);
  (def.parent ? groups[def.parent] : parentObj).add(group);
  groups[def.name] = group;
  partDefs[def.name] = def;
  const mesh = surfelMesh(def);
  partMeshes[def.name] = mesh;
  group.add(mesh);
  meshes.push(mesh);
  total += def.count;
  return group;
}

function build() {
  const shipRoot = new THREE.Group();
  scene.add(shipRoot);
  groups.root = shipRoot;
  for (const d of buildShip()) addPart(d, shipRoot);
  // Super Heavy, under the ship for the orbital launch
  addPart(buildBooster(), shipRoot);
  groups.booster.position.set(0, -BOOSTER_H, 0);
  groups.booster.visible = false;
  const bplume = pointMesh(1400, () => ({ p: [0, 0, 0], s: 0.02 }), boosterPlumeFx());
  groups.booster.add(bplume);
  meshes.push(bplume);
  for (const d of buildSite()) addPart(d, scene);
  // Starship, Super Heavy and every facility can break into their members on a crash
  for (const name of ["ship", "fwdL", "fwdR", "aftL", "aftR", "legs", "booster", "tower", "armL", "armR", "bay", "padA", "padB"]) {
    const sh = makeShatter(partDefs[name]), mesh = partMeshes[name];
    mesh.objectModifier = sh.mod;
    mesh.frustumCulled = false;
    mesh.updateGenerator();
    shatters[name] = { ...sh, group: groups[name] };
    resetShatter(shatters[name]);
  }
  const ground = buildGround();
  const gmesh = surfelMesh(ground);
  scene.add(gmesh);
  meshes.push(gmesh);
  total += ground.count;

  const ship = groups.ship;
  const plume = pointMesh(900, () => ({ p: [0, 0, 0], s: 0.02 }), plumeFx());
  const plasma = pointMesh(700, () => ({ p: [0, 0, 0], s: 0.02 }), plasmaFx());
  const glowList = [];
  halo(glowList, [0, -0.3, 0], 0.2, NIGHT_RAMPS.warm[2]);
  const engGlow = pointMesh(glowList.length, (k) => glowList[k], haloFx(true));
  ship.add(plume, plasma, engGlow);
  const steam = pointMesh(900, () => ({ p: [0, 0, 0], s: 0.05 }), steamFx());
  const boom = pointMesh(1000, () => ({ p: [0, 0, 0], s: 0.05 }), boomFx());
  scene.add(steam, boom);

  // lamp halos
  const lamps = [];
  for (const y of [0.6, 1.25, 2.7]) for (const x of [-0.12, 0.12]) halo(lamps, [x, y, 0.27], 0.07, NIGHT_RAMPS.warm[4]);
  halo(lamps, [2.4, 0.3, -1.8], 0.2, NIGHT_RAMPS.warm[4]);
  for (const p of [[0.15, TOWER_H + 0.44, 0.15], [0, TOWER_H + 0.36, 0.46], [-3.2, 2.55, -2.8], [0.56, BUILDING.h + 0.1, BUILDING.z], [-0.56, BUILDING.h + 0.1, BUILDING.z]]) halo(lamps, p, 0.06, NIGHT_RAMPS.red[2]);
  const lampGlow = pointMesh(lamps.length, (k) => lamps[k], haloFx(false));
  scene.add(lampGlow);

  // target beams: a dashed column of light over the catch point and pad B
  const beam = (x, y0, z, height) => {
    const list = [];
    for (let y = y0; y < y0 + height; y += 0.7)
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        list.push({ p: [x + Math.cos(a) * 0.28, y, z + Math.sin(a) * 0.28], s: 0.05, c: BEAM, a: 0.36 });
      }
    const m = pointMesh(list.length, (k) => list[k], beamFx());
    m.visible = false;
    scene.add(m);
    meshes.push(m);
    return m;
  };
  beams.descent = beam(0, ARM_Y + 2.2, CATCH[2], 95);
  beams.hop = beam(0, 0.4, PAD_B, 40);

  // stars, the moon (night) and the sun (day) ride with the camera so they
  // stay at infinity; the sky's colour itself comes from the pixel pass
  skyGroup = new THREE.Group();
  scene.add(skyGroup);
  nightSky = new THREE.Group();
  daySky = new THREE.Group();
  skyGroup.add(nightSky, daySky);
  const rnd = mulberry32(12);
  const sky = [];
  for (let k = 0; k < 1100; k++) {
    const u = rnd() * 2 - 1, a = rnd() * 6.2832, y = u * 0.98, rr = Math.sqrt(1 - y * y);
    sky.push({ p: [Math.cos(a) * rr * 160, y * 160, Math.sin(a) * rr * 160], s: 0.24 + rnd() * rnd() * 0.5, c: ["#e8ecf3", "#b9c2d4", "#ffd674", "#8590ab"][Math.floor(rnd() * 4)] });
  }
  const md = new THREE.Vector3(...THEMES.night.key).multiplyScalar(150);
  sky.push({ p: md.toArray(), s: 4.4, c: "#f4f2ea" });
  for (const [dx, dy, r] of [[-1.4, 1.1, 1.1], [1.6, -0.6, 0.9], [0.2, -2.0, 0.7], [1.2, 1.9, 0.5]])
    sky.push({ p: [md.x + dx * 0.8, md.y + dy, md.z - dx * 0.5], s: r, c: "#b9c2d4" });
  const moonHalo = [];
  halo(moonHalo, md.clone().multiplyScalar(1.01).toArray(), 17, "#232a48");
  nightSky.add(pointMesh(sky.length, (k) => sky[k]), pointMesh(moonHalo.length, (k) => moonHalo[k]));
  const sd = new THREE.Vector3(...THEMES.day.key).multiplyScalar(150), sun = [{ p: sd.toArray(), s: 5.2, c: THEMES.day.disc }];
  halo(sun, sd.clone().multiplyScalar(1.01).toArray(), 19, "#f3e2b0");
  daySky.add(pointMesh(sun.length, (k) => sun[k]));

  // cloud banks along the descent (moonlit grey at night, white by day): background only (x < 0), so they
  // never come between the camera and the ship
  const clouds = [];
  for (let k = 0; k < 110; k++) {
    const y = 10 + rnd() * 82, along = 0.6 + (y / 96) * 38;
    const cx = -2.5 - rnd() * 14, cz = along + (rnd() - 0.5) * 22, w = 0.6 + rnd() * 1.5;
    for (let j = 0; j < 55; j++) {
      const u = rnd() * 6.2832, v = Math.sqrt(rnd());
      const px = cx + Math.cos(u) * v * w, pz = cz + Math.sin(u) * v * w * 1.8, py = y + (rnd() - 0.35) * 0.3 * (1 - v * v);
      const tone = py - y > 0.06 ? 0.95 : rnd() < 0.6 ? 0.3 : 0.62; // lit tops, shaded bellies
      clouds.push({ p: [px, py, pz], s: 0.08 + rnd() * 0.1, c: new THREE.Color(tone, tone, tone).getHex() });
    }
  }
  const cloudMesh = pointMesh(clouds.length, (k) => clouds[k], cloudFx());
  scene.add(cloudMesh);
  meshes.push(cloudMesh);

  meshes.push(plume, plasma, engGlow, steam, boom, lampGlow);

  // everything on the ground, so it can be hidden in space
  siteGroup = new THREE.Group();
  for (const c of [...scene.children]) if (![shipRoot, skyGroup, spark, boom].includes(c)) siteGroup.add(c);
  scene.add(siteGroup);

  // the planet, for the orbital mission
  spaceGroup = new THREE.Group();
  spaceGroup.visible = false;
  scene.add(spaceGroup);
  const E = buildEarth();
  const radial = (def, size, flat, color, modifier, alpha = 1) => {
    const c = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Quaternion(), col = new THREE.Color(), sc = new THREE.Vector3(size, size, size * flat);
    const mesh = new SplatMesh({
      constructSplats: (sp) => {
        for (let i = 0; i < def.count; i++) {
          c.fromArray(def.p, i * 3);
          q.setFromUnitVectors(Z, n.copy(c).normalize());
          color(col, i);
          sp.pushSplat(c, sc, q, alpha, col);
        }
      },
    });
    mesh.worldModifier = modifier;
    mesh.updateGenerator();
    spaceGroup.add(mesh);
    meshes.push(mesh);
    return mesh;
  };
  radial(E.surface, 0.14, 0.4, (col, i) => col.setRGB(E.surface.attr[i * 3] / MAT_SCALE, E.surface.attr[i * 3 + 1], 1), earthFx());
  radial(E.clouds, 0.17, 0.35, (col, i) => col.setRGB(E.clouds.attr[i * 2], E.clouds.attr[i * 2 + 1], 0), earthCloudFx());
  radial(E.atmo, 0.75, 1, (col) => col.setRGB(1, 1, 1), atmoFx(), 0.4);
  return total + 660 + 700 + 900 * 2 + sky.length + clouds.length + E.surface.count + E.clouds.count + E.atmo.count + 1400;
}

// ---------------------------------------------------------------- sizing
function resize() {
  const { w, h } = viewportSize();
  renderer.setSize(w, h);
  const px = state.pixel || defaultPixel();
  state.pixelUsed = px;
  const lw = Math.max(1, Math.round(w / px)), lh = Math.max(1, Math.round(h / px));
  rt.setSize(lw * state.ss, lh * state.ss);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.setSizes(lw, lh, px * dpr, state.ss);
}
window.addEventListener("resize", resize);

// ---------------------------------------------------------------- pose helpers
const qPitch = new THREE.Quaternion(), qRoll = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), ZA = new THREE.Vector3(0, 0, 1);
const offs = new THREE.Vector3(), tmpV = new THREE.Vector3(), engLocal = new THREE.Vector3(0, -0.28, 0);

// Plume dynamics: smooths TVC nozzle gimbal, rotational/slipstream trail, and
// ignition surge so the flame bends with turns and breathes with throttle.
const plumeState = { phase: 0, gimbal: 0, bend: 0, bendX: 0, surge: 0, prevThr: 0, prevPitch: null, prevRoll: 0, prevW: 0 };
const wrapDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
function resetPlume() {
  plumeState.gimbal = plumeState.bend = plumeState.bendX = plumeState.surge = plumeState.prevThr = plumeState.prevW = 0;
  plumeState.prevPitch = null;
  uPlume.value.set(0, 0, 0, 0);
}
function stepPlume(dt, thr, pitchDeg, wDeg, vyU, vzU, rho = 1, vac = 0, rollW = 0) {
  if (dt <= 0) return;
  const ps = plumeState;
  ps.phase = (ps.phase + dt * (1.7 + 2.4 * thr)) % 1000;
  if (ps.prevPitch === null) { ps.prevPitch = pitchDeg; ps.prevW = wDeg; ps.prevThr = thr; }
  if (thr > 0.05 && ps.prevThr <= 0.02) ps.surge = Math.max(ps.surge, 0.85);
  const dThr = (thr - ps.prevThr) / Math.max(dt, 1e-3);
  ps.surge = Math.max(-0.25, Math.min(1.0, ps.surge * Math.exp(-dt * 5.5) + Math.max(-0.25, Math.min(0.45, dThr * 0.28)) * Math.min(1, dt * 10)));
  ps.prevThr = thr;

  const dw = Math.max(-300, Math.min(300, (wDeg - ps.prevW) / Math.max(dt, 1e-3)));
  ps.prevW = wDeg;
  ps.prevPitch = pitchDeg;
  const gimbalWant = thr > 0.01 ? Math.max(-0.24, Math.min(0.24, (dw / 240) * 0.16 + (wDeg / 50) * 0.10)) : 0;
  ps.gimbal += (gimbalWant - ps.gimbal) * (1 - Math.exp(-dt * 22));

  const pr = pitchDeg * (Math.PI / 180), wRad = wDeg * (Math.PI / 180);
  const vCross = vyU * Math.sin(pr) - vzU * Math.cos(pr);
  const soft = 1.35 - 0.5 * thr;
  const bendWant = thr > 0.01
    ? Math.max(-1.35, Math.min(1.35, wRad * 0.95 * soft + Math.max(-0.85, Math.min(0.85, vCross * 0.52)) * rho * soft - Math.sin(pr) * 0.28 * rho * (1.25 - 0.55 * thr)))
    : 0;
  ps.bend += (bendWant - ps.bend) * (1 - Math.exp(-dt * 6.5));
  const bxWant = thr > 0.01 ? Math.max(-0.35, Math.min(0.35, -rollW * (Math.PI / 180) * 0.5)) : 0;
  ps.bendX += (bxWant - ps.bendX) * (1 - Math.exp(-dt * 6.5));

  uPlume.value.set(ps.gimbal, ps.bend, ps.surge, vac);
  uJet.value.set(ps.phase, ps.bendX);
  engLocal.set(0, -0.28, Math.sin(ps.gimbal + ps.bend * 0.15) * 0.28);
}
// place the ship from its centre of mass (scene units) and attitude (degrees)
function poseShip(comY, comZ, pitch, roll = 0) {
  const root = groups.root;
  qRoll.setFromAxisAngle(ZA, THREE.MathUtils.degToRad(roll));
  qPitch.setFromAxisAngle(X, THREE.MathUtils.degToRad(pitch));
  root.quaternion.copy(qRoll).multiply(qPitch);
  offs.set(0, COM_Y, 0).applyQuaternion(root.quaternion);
  root.position.set(0, comY, comZ).sub(offs);
}
function setFlaps(fwdL, fwdR, aftL, aftR) {
  groups.fwdR.rotation.y = -fwdR; groups.fwdL.rotation.y = fwdL;
  groups.aftR.rotation.y = -aftR; groups.aftL.rotation.y = aftL;
}
function setArms(a, dy = 0) {
  groups.armR.rotation.y = a; groups.armL.rotation.y = -a;
  groups.armR.position.y = groups.armL.position.y = ARM_Y + dy;
}

// ---------------------------------------------------------------- cameras
const CATCH_CENTER = new THREE.Vector3(CATCH[0], 1.6, CATCH[2] - 0.2);
const look = new THREE.Vector3();
let fov = 32;
function setFov(f) { if (Math.abs(f - fov) > 0.01) { fov = f; camera.fov = f; camera.updateProjectionMatrix(); } }

// the menu's attract loop: the scripted catch, with a cut for each act
function attractCamera(t, com) {
  const fit = portraitFit(camera.aspect);
  let targetFov = 32;
  if (t < T_IGNITE - 0.3) {
    const a = 0.55 + t * 0.03;
    camera.position.set(com.x + Math.sin(a) * 4.6 * fit, com.y + 1.9, com.z + Math.cos(a) * 4.6 * fit);
    camera.lookAt(look.set(com.x, com.y - 0.5, com.z));
  } else if (t < 12) {
    camera.position.set(com.x + 6.2 * fit, com.y + 0.5, com.z - 0.6 + (t - T_IGNITE) * 0.12);
    camera.lookAt(com);
  } else if (t < 17.2) {
    camera.position.set(2.8 * fit, 0.32, 4.4 * fit);
    look.copy(com).lerp(CATCH_CENTER, 0.25);
    camera.lookAt(look);
    targetFov = 44;
  } else {
    const k = t - 17.2, a = 0.75 + k * 0.04, d = (8.2 - 1.6 * smooth(k / 5)) * fit;
    camera.position.set(CATCH_CENTER.x + Math.sin(a) * d, 1.0 + 0.6 * smooth(k / 6), CATCH_CENTER.z + Math.cos(a) * d);
    camera.lookAt(look.copy(CATCH_CENTER).lerp(com, 0.3));
  }
  setFov(targetFov);
}

// The game camera: a steady side view. It looks across the flight plane
// from +x (turned 20° towards the sea), so steering, with the stick or ← →,
// always turns it the way it looks on screen. It leads the ship along its
// velocity, leans towards the target, pulls back with speed and pulls in for
// the landing.
const CAM_DIR = new THREE.Vector3(0.94, 0.13, 0.34).normalize();
const ZOOMS = [1, 1.55, 0.72], ZOOM_NAMES = ["FOLLOW", "WIDE", "CLOSE"];
// W S swing the camera up over the ship or down beneath it, A D swing it round
// to either side, always looking at the same point, so the ship stays in frame:
// cam.pan is the extra elevation and cam.yaw the swing, in radians. The swing
// stops at 70°, short of looking along the flight plane, so steering still
// turns the ship the way it looks on screen.
const PAN_MAX = 0.95, PAN_RATE = 0.9, YAW_MAX = 1.22, YAW_RATE = 1.1;
const cam = { focus: new THREE.Vector3(), dist: 8, zoom: 0, pan: 0, yaw: 0, snap: true, shake: 0 };
const want = new THREE.Vector3(), lead = new THREE.Vector3(), toT = new THREE.Vector3(), tgt = new THREE.Vector3();
function stepPan(dt) {
  const dir = (keys.panUp ? 1 : 0) - (keys.panDown ? 1 : 0);
  if (dir) cam.pan = Math.max(-PAN_MAX, Math.min(PAN_MAX, cam.pan + dir * PAN_RATE * dt));
  const side = (keys.panRight ? 1 : 0) - (keys.panLeft ? 1 : 0);
  if (side) cam.yaw = Math.max(-YAW_MAX, Math.min(YAW_MAX, cam.yaw + side * YAW_RATE * dt));
}
const camDir = new THREE.Vector3(), panAxis = new THREE.Vector3(), WORLD_UP = new THREE.Vector3(0, 1, 0);
// the view direction swung round `up` by the yaw, then tilted by the pan
// angle about the horizontal axis across it (horizontal relative to `up`)
function panDir(base, up) {
  camDir.copy(base);
  if (cam.yaw) camDir.applyAxisAngle(up, cam.yaw);
  if (cam.pan) camDir.applyAxisAngle(panAxis.crossVectors(camDir, up).normalize(), cam.pan);
  return camDir;
}
function gameCamera(g, dt, shipC) {
  stepPan(dt);
  const live = g.status === "flying" ? 1 : 0;
  const vz = (g.vz / U) * live, vy = (g.vy / U) * live, speed = Math.hypot(vz, vy);
  tgt.set(0, g.mission.target.y / U, g.mission.target.z / U);
  toT.subVectors(tgt, shipC);
  const dT = toT.length();
  // lead along the velocity (less vertically, so climbs and falls stay framed)
  const narrow = Math.max(0.3, Math.min(1, camera.aspect / 1.3)); // portrait: less sideways lead
  lead.set(0, vy * 0.3, vz * 0.55 * narrow);
  if (lead.length() > 2.2) lead.setLength(2.2);
  want.copy(shipC).add(lead);
  // lean sideways towards the target while it's far, frame both as it gets close
  const dzT = toT.z;
  want.z += Math.sign(dzT) * Math.min(2.0, Math.abs(dzT) * 0.2) * narrow;
  if (dT < 7) want.lerp(tmpV.copy(shipC).add(tgt).multiplyScalar(0.5), 0.4 * (1 - dT / 7));
  // the lead and the lean only make sense seen side on: swung round, look at the ship
  if (cam.yaw) want.lerp(shipC, Math.abs(Math.sin(cam.yaw)));
  let dist = 6.2 + Math.min(speed, 4) * 0.7 + Math.min(dT, 10) * 0.16;
  if (g.status === "flying" && !g.lit && g.mission.id === "descent") dist += 1.2; // the glide: more sky
  dist *= ZOOMS[cam.zoom] * portraitFit(camera.aspect);
  want.y = Math.max(0.15, Math.max(want.y + 0.35, 1.0));
  if (cam.snap) { cam.focus.copy(want); cam.dist = dist; cam.snap = false; }
  cam.focus.lerp(want, 1 - Math.exp(-dt * 4.5));
  cam.dist += (dist - cam.dist) * (1 - Math.exp(-dt * 1.6));
  camera.position.copy(cam.focus).addScaledVector(panDir(CAM_DIR, WORLD_UP), cam.dist);
  camera.position.y = Math.max(camera.position.y, 0.25);
  if (cam.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake;
    cam.shake = Math.max(0, cam.shake - dt * 0.5);
  }
  camera.lookAt(cam.focus);
  setFov(34);
}

// ---------------------------------------------------------------- game state
// Input: one button for the engines (space, the right mouse button or the
// on-screen THRUST button), a slide stick (or ← →, A D) to steer, and F
// (or the on-screen ⏩) to speed up time.
const keys = { burn: false, left: false, right: false, warp: false, panUp: false, panDown: false, panLeft: false, panRight: false, steer: 0 };
// every press of the thrust button burns for at least this long, so a tap
// quicker than a frame (the fine control, with a single button) still registers
const BURN_PULSE = 0.06;
let burnPulse = 0;
const burnDown = () => { keys.burn = true; burnPulse = BURN_PULSE; };
const flightInput = () => ({ burn: keys.burn || burnPulse > 0, steer: keys.steer, left: keys.left, right: keys.right });
let mode = "loading", game = null, attractT = 0, endTimer = 0, paused = false, steam = 0, caughtAt = -1, lastTime = 0;
let ui = null, flapAnim = 0, touchMode = false, touch = null;
const DT = 1 / 120;
let acc = 0;

const MISSION_ORDER = ["descent", "hop", "orbit"];
const nextMission = (m) => MISSION_ORDER[(MISSION_ORDER.indexOf(m) + 1) % MISSION_ORDER.length];
let cur = { mission: "descent", diff: "cadet" };
function setMode(m) { mode = m; document.documentElement.classList.toggle("ss-play", m === "play"); }
function startGame(missionId, diffId) {
  cur = { mission: missionId, diff: diffId };
  stickEnd();
  clearTransition();
  resetFacilities();
  attachBooster();
  boosterRun = null;
  if (view !== "local") setView("local");
  orb = null;
  game = null;
  if (missionId === "orbit") {
    orb = newOrbitGame(diffId);
    orbPredAt = 0;
  } else {
    game = newGame(MISSIONS[missionId], DIFFICULTY[diffId]);
    game.missionKey = missionId; game.diffKey = diffId;
  }
  setMode("play");
  paused = false;
  acc = 0;
  steam = 0;
  caughtAt = -1;
  endTimer = 0;
  cam.snap = true;
  cam.pan = cam.yaw = 0;
  cam.shake = 0;
  groups.root.visible = true;
  groups.legs.visible = missionId === "hop";
  groups.booster.visible = missionId === "orbit";
  beams.descent.visible = missionId === "descent";
  beams.hop.visible = missionId === "hop";
  boosterScore = null;
  orbWarp = 1;
  uAux.value.z = -1;
  uEx.value.w = 0;
  if (orb) ui.showOrbit(orb); else ui.showFlight(game);
  touch?.show(touchMode);
  touch?.setPaused(false);
  ui.toast({ descent: "ENTRY INTERFACE", hop: "PAD A · READY", orbit: "STARBASE · GO FOR LAUNCH" }[missionId]);
}
function togglePause() { paused = !paused; stickEnd(); touch?.setPaused(paused); }
function cycleCamera() { cam.zoom = (cam.zoom + 1) % ZOOMS.length; cam.pan = cam.yaw = 0; cam.snap = view === "space"; ui.toast(`CAMERA · ${(view === "space" ? SPACE_ZOOM_NAMES : ZOOM_NAMES)[cam.zoom]}`); }
function toMenu() {
  setMode("menu");
  stickEnd();
  clearTransition();
  game = null;
  orb = null;
  if (view !== "local") setView("local");
  resetFacilities();
  attachBooster();
  groups.booster.visible = false;
  uEx.value.w = 0;
  attractT = 0;
  groups.root.visible = true;
  groups.legs.visible = false;
  beams.descent.visible = beams.hop.visible = false;
  uAux.value.z = -1;
  ui.showMenu();
  touch?.show(false);
}

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === " " || k === "f" || k.startsWith("Arrow")) e.preventDefault();
  if (k === "-" || k === "=" || k === "+") {
    // art-pixel size: chunkier or finer
    state.pixel = Math.max(2, Math.min(10, (state.pixel || state.pixelUsed) + (k === "-" ? -1 : 1)));
    resize();
    return ui.toast(`PIXEL SIZE ${state.pixel}`);
  }
  if (k === "t") return toggleTheme();
  if (mode === "menu") return ui.menuKey(k === "enter" ? "Enter" : k);
  if (k === "w") { keys.panUp = true; return; }
  if (k === "s") { keys.panDown = true; return; }
  if (k === "a") { keys.panLeft = true; return; }
  if (k === "d") { keys.panRight = true; return; }
  if (mode === "play") {
    if (k === "ArrowLeft") keys.left = true;
    else if (k === "ArrowRight") keys.right = true;
    else if (k === " ") burnDown();
    else if (k === "f") keys.warp = true;
    else if (k === "p") togglePause();
    else if (k === "c") cycleCamera();
    else if (k === "r") startGame(cur.mission, cur.diff);
    else if (k === "Escape") toMenu();
  } else if (mode === "result") {
    if (k === "Enter" || k === "r") startGame(cur.mission, cur.diff);
    else if (k === "n") startGame(nextMission(cur.mission), cur.diff);
    else if (k === "Escape") toMenu();
  }
});
window.addEventListener("keyup", (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === "ArrowLeft") keys.left = false;
  if (k === "ArrowRight") keys.right = false;
  if (k === "w") keys.panUp = false;
  if (k === "s") keys.panDown = false;
  if (k === "a") keys.panLeft = false;
  if (k === "d") keys.panRight = false;
  if (k === " ") keys.burn = false;
  if (k === "f") keys.warp = false;
});
window.addEventListener("blur", () => { stickEnd(); keys.burn = keys.left = keys.right = keys.warp = keys.panUp = keys.panDown = keys.panLeft = keys.panRight = false; });

// The slide stick: press anywhere on the play field and a small stick appears
// there. Slide right and the nose turns right, further for more; let go and it
// centres. Past full deflection the stick follows the pointer, so sliding back
// always answers at once.
const STICK = 64, STICK_DEAD = 5; // px to full deflection, and to the first response
const stick = { id: null, x: 0, y: 0 };
let burnPtr = null; // the pointer holding the right mouse button
const canvas = renderer.domElement;
function stickStart(e) {
  if (stick.id !== null || mode !== "play" || paused || !game) return;
  stick.id = e.pointerId;
  stick.x = e.clientX;
  stick.y = e.clientY;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  document.documentElement.classList.add("ss-steer");
  touch?.setSteer(true);
  ui.stick(stick.x, stick.y, 0);
}
function stickMove(e) {
  if (e.pointerId !== stick.id) return;
  stick.x = Math.max(e.clientX - STICK, Math.min(e.clientX + STICK, stick.x));
  const dx = e.clientX - stick.x, d = Math.max(0, Math.abs(dx) - STICK_DEAD) / (STICK - STICK_DEAD);
  keys.steer = Math.sign(dx) * d;
  ui.stick(stick.x, stick.y, dx);
}
function stickEnd() {
  if (stick.id === null) return;
  stick.id = null;
  keys.steer = 0;
  document.documentElement.classList.remove("ss-steer");
  touch?.setSteer(false);
  ui.stick(null);
}
canvas.addEventListener("pointerdown", (e) => {
  if (mode !== "play") return;
  if (e.button === 2) { burnPtr = e.pointerId; burnDown(); } // the mouse's thrust button
  else if (e.button === 0) stickStart(e);
});
canvas.addEventListener("pointermove", stickMove);
for (const ev of ["pointerup", "pointercancel"]) canvas.addEventListener(ev, (e) => {
  if (e.pointerId === burnPtr) { burnPtr = null; keys.burn = false; }
  if (e.pointerId === stick.id) stickEnd();
});
canvas.addEventListener("lostpointercapture", (e) => { if (e.pointerId === stick.id) stickEnd(); });
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// what to tell the pilot right now
function coach(g) {
  if (g.status !== "flying") return [null];
  const p = shipPoints(g), alt = p.base[1], d = g.diff, tilt = Math.abs(g.pitch);
  const burn = touchMode ? "hold THRUST" : "hold space";
  if (g.booster) {
    const hang = hangY(g) * U, burnAt = stoppingDistance(g) * 1.2 + 130 + hang, dz = g.mission.target.z - g.z;
    const way = dz > 0 ? "←" : "→", close = Math.abs(dz) < 12;
    if (!g.lit) {
      if (g.fuel <= 0) return ["OUT OF FUEL", true];
      if (alt < burnAt && g.vy < -20) return [`LANDING BURN · ${burn} NOW`, true];
      return [`You have the booster · lean ${way} to drift towards the tower · get ready to burn`, false];
    }
    if (tilt > 25) return [`Too much lean: steer ${g.pitch > 0 ? "→" : "←"} to straighten up`, true];
    if (close && alt < hang + 60) return [`Come down slowly between the arms: ≤ ${d.vy} m/s down, ≤ ${d.vh} m/s sideways`, false];
    if (alt < hang + 60) return [`Stay above the arms · move ${way} over the green beam`, true];
    return [`Brake with the engines · lean ${way} towards the green beam, then straighten up`, false];
  }
  if (g.mission.id === "descent") {
    const stop = stoppingDistance(g), burnAt = stop * 1.25 + 160;
    if (!g.lit) {
      if (g.fuel <= 0) return ["OUT OF FUEL", true];
      if (alt < burnAt) return [`${burn} NOW, then steer ← to flip upright`, true];
      if (alt < burnAt + 300) return [`Get ready to burn (${burn})`, false];
      if (g.t < 9) return [`Belly-flop glide · steer ⟷: nose down (→) flies farther, nose up (←) falls shorter${touchMode ? "" : " · F: time warp"}`, false];
      return ["Line up with the tower (green beam): watch the dotted path on the radar", false];
    }
    if (g.pitch < -35) return ["STEER ← TO FLIP UPRIGHT", true];
    if (alt > 260) return ["Burn hard · steer ← to brake your forward drift", false];
    const zu = g.z / U;
    if (Math.abs(zu - CATCH[2]) < 0.4 && alt < 110) return [g.arms < 0.5 ? "CHOPSTICKS CLOSING · ease off and come down slowly" : "In the window · come down slowly", false];
    return [`Slide under the arms (beam) · keep it upright · tap the thrust to slow to ≤ ${d.vy} m/s down, ≤ ${d.vh} m/s sideways, ≤ ${d.tilt}° tilt`, false];
  }
  if (!g.airborne) return [`${burn} to lift off · hovering takes about 50%: tap it on and off`, false];
  const zu = g.z / U;
  if (zu < BUILDING.z + 1.2 && alt < (BUILDING.h + 0.6) * U) return ["Climb above the high bay before you steer ← towards pad B", alt < BUILDING.h * U && zu > BUILDING.z - 1.8];
  if (Math.abs(zu - PAD_B) < 1.6 && alt < 70) return [`Over pad B · settle straight down: ≤ ${d.vy} m/s, ≤ ${d.vh} m/s sideways, ≤ ${d.tilt}°`, false];
  if (tilt > 25) return [`Too much lean: steer ${g.pitch > 0 ? "→" : "←"} to level out or you'll lose height`, true];
  return ["Steer ← to fly to pad B, → to slow down · tap the thrust to keep your height", false];
}

// ---------------------------------------------------------------- shattering
// which meshes break for each kind of hit; how far the blast reaches (whose
// joints give way at once) and how hard it throws; and whether the part above
// the impact topples: the axis (x, z) it stands on, how far around it counts,
// the structure's half depth, which it tips over, and how hard the landing
// throws its members (concrete panels do not bounce like steel bars)
const SHATTER = {
  tower: { parts: ["tower", "armL", "armR"], blast: 1.3, speed: 1, topple: 0.55, axis: [0, 0], hinge: 0.2 },
  mount: { parts: ["tower"], blast: 0.6, speed: 0.6, axis: [0, CATCH[2]], hinge: 0.2 },
  arms: { parts: ["armL", "armR"], blast: 0.6, speed: 0.5, axis: [0, 0], hinge: 0 },
  bay: { parts: ["bay"], blast: 0.9, speed: 0.5, topple: 1.0, axis: [0, BUILDING.z], hinge: BUILDING.hz, shock: 0.35 },
  padA: { parts: ["padA"], blast: 0.7, speed: 0.5, axis: [0, PAD_A], hinge: 0 },
  padB: { parts: ["padB"], blast: 0.7, speed: 0.5, axis: [0, PAD_B], hinge: 0 },
};
const debris = [];
let armFreeze = false, shipFreeze = false;
const qG = new THREE.Quaternion(), qGI = new THREE.Quaternion(), qW = new THREE.Quaternion(), pW = new THREE.Vector3(), pBase = new THREE.Vector3(), pNose = new THREE.Vector3();
const wreckFloor = (x, z) => (Math.hypot(x, z - PAD_A) < PAD_R || Math.hypot(x, z - PAD_B) < PAD_R ? PAD_TOP : duneHeight(x, z));
const wreckWater = (x, z) => z > shoreAt(x);

function collectWorldMembers(names, rideFn = null) {
  const parts = [], members = [];
  for (const name of names) {
    const sh = shatters[name], world = sh.group.matrixWorld;
    parts.push({ sh, local: new THREE.Matrix4().copy(world).invert(), count: sh.def.members.length, base: members.length });
    for (const m of sh.def.members) members.push({ c: pW.fromArray(m.c).applyMatrix4(world).toArray(), pts: m.pts.map((p) => pW.fromArray(p).applyMatrix4(world).toArray()), ride: rideFn ? rideFn(name) : false });
  }
  return { parts, members };
}

// the ship hit a facility at P (world) with velocity shipV (scene units/s)
function shatterFacility(hit, P, shipZ, shipV) {
  const def = SHATTER[hit];
  if (!def) return;
  scene.updateMatrixWorld(true);
  const ride = hit === "tower" && P.y < ARM_Y; // the chopsticks ride down with the tower
  if (def.parts.some((n) => n.startsWith("arm"))) armFreeze = true; // and stay where they broke
  const { parts, members } = collectWorldMembers(def.parts, (name) => ride && name.startsWith("arm"));
  const d = { sim: newShatter(members, { p: P.toArray(), v: shipV, blast: def.blast, speed: def.speed, topple: def.topple || 0, axis: def.axis, hinge: def.hinge, shock: def.shock, dir: shipZ > def.axis[1] ? -1 : 1 }), parts };
  debris.push(d);
  for (const { sh } of parts) sh.on.value = 1;
  uploadDebris(d);
}

// Starship or Super Heavy breaking apart into hull panels, flaps and Raptor bells
function shatterVehicle(P, shipV, inSpace = false) {
  scene.updateMatrixWorld(true);
  const boosterOnly = !groups.root.visible && groups.booster.visible;
  const names = boosterOnly ? ["booster"] : ["ship", "fwdL", "fwdR", "aftL", "aftR", ...(groups.legs.visible ? ["legs"] : []), ...(groups.booster.visible ? ["booster"] : [])];
  const baseObj = boosterOnly || groups.booster.visible ? groups.booster : groups.ship;
  const noseObj = boosterOnly ? groups.booster : groups.ship;
  baseObj.localToWorld(pBase.set(0, 0, 0));
  noseObj.localToWorld(pNose.set(0, boosterOnly ? BOOSTER_H : 1.93, 0));
  const { parts, members } = collectWorldMembers(names);
  const seed = Math.max(1, Math.round(Math.abs(P.z * 97 + P.y * 53 + shipV[1] * 31 + shipV[2] * 17)) | 0);
  const d = { sim: newShipWreck(members, { p: P.toArray(), v: shipV, base: pBase.toArray(), nose: pNose.toArray(), space: inSpace, floor: wreckFloor, water: wreckWater, seed }), parts };
  shipFreeze = true;
  debris.push(d);
  for (const { sh } of parts) sh.on.value = 1;
  uploadDebris(d);
}

// the members' transforms, back into each mesh's own space and up to the GPU
function uploadDebris(d) {
  const x = shatterTransforms(d.sim), scorch = d.sim.scorch;
  for (const { sh, local, count, base } of d.parts) {
    qG.setFromRotationMatrix(local);
    qGI.copy(qG).invert();
    for (let m = 0; m < count; m++) {
      const gm = base + m, o = gm * 7, e = m * 8;
      pW.set(x[o], x[o + 1], x[o + 2]).applyMatrix4(local);
      qW.set(x[o + 3], x[o + 4], x[o + 5], x[o + 6]).premultiply(qG).multiply(qGI);
      sh.data.set([pW.x, pW.y, pW.z, scorch[gm], qW.x, qW.y, qW.z, qW.w], e);
    }
    sh.members.needsUpdate = true;
  }
}
function updateShatter(dt) {
  for (const d of debris) {
    if (!d.sim.active) continue;
    stepShatter(d.sim, dt);
    uploadDebris(d);
  }
}
function resetFacilities() {
  debris.length = 0;
  armFreeze = false;
  shipFreeze = false;
  resetPlume();
  for (const sh of Object.values(shatters)) resetShatter(sh);
}
// the debris code runs slowly the first time, so run both paths once while loading
function warmUpShatter() {
  const sim1 = newShatter(shatters.tower.def.members, { p: [0, 1.5, 0.4], v: [0, 0, 0], blast: 1.3, speed: 1, topple: 0.55, axis: [0, 0], hinge: 0.2, dir: -1 });
  const sim2 = newShipWreck(shatters.ship.def.members, { p: [0, 0.1, 0], v: [0, -1, 0], base: [0, 0.1, 0], nose: [0, 2.0, 0], floor: wreckFloor, water: wreckWater });
  for (let k = 0; k < 90; k++) { stepShatter(sim1, 1 / 60); stepShatter(sim2, 1 / 60); }
  shatterTransforms(sim1);
  shatterTransforms(sim2);
}
// a crash: fireball at the impact, the vehicle breaks into a wreck, and any hit facility shatters
function crashFx(P, hit, shipZ, shipV = [0, 0, 0], inSpace = false) {
  cam.shake = 0.35;
  uAux.value.z = 0;
  uBoom.value.copy(P);
  shatterVehicle(P, shipV, inSpace);
  if (hit) shatterFacility(hit, P, shipZ, shipV);
}

// ---------------------------------------------------------------- orbital mission
// the booster's return: null until staging, "flyback" while it turns round in
// space, "landing" while the player flies it, "done" after
let boosterRun = null, boosterScore = null, flybackT = 0;
let orb = null, view = "local", orbWarp = 1, orbPredAt = 0;
const orbInfo = { el: null, err: null, path: [], guide: 0, warp: 1 };
const D2R = Math.PI / 180;
const SPACE_ZOOMS = [11, 30, 135], SPACE_ZOOM_NAMES = ["FOLLOW", "WIDE", "MAP"];
const ORB_EVENTS = { liftoff: "LIFTOFF", staging: "STAGING · BOOSTER SEP", maxq: "MAX-Q", orbit: "ORBIT ACHIEVED", deorbit: "DEORBIT · HEADING HOME", ignite: "IGNITION", flameout: "FLAMEOUT · NO FUEL" };

// leaving and re-entering the air: the sky and haze fade into space with
// altitude, and the switch between the launch view and space is a dissolve
let trans = null; // { t, phase: "out" | "hold" | "in", to }
function setSpaceFade(f) {
  uSpace.value = f;
  post.setSpaceFade(f, SPACE_BG);
  if (view === "local") nightSky.visible = !isDay() || f > 0.45; // stars come out by day too, high up
}
const spaceFadeAt = (altKm) => smooth((altKm - 1.0) / 4.6);
function beginTransition(to) { if (!trans) trans = { t: 0, phase: "out", to }; }
function updateTransition(dt) {
  if (!trans) return;
  trans.t += dt;
  if (trans.phase === "out") {
    const k = Math.min(1, trans.t / 0.35);
    post.setBlackout(k);
    if (k >= 1) trans = trans.to ? (setView(trans.to), { t: 0, phase: "in" }) : { t: 0, phase: "hold" };
  } else if (trans.phase === "hold") post.setBlackout(1);
  else {
    const k = Math.min(1, trans.t / 0.7);
    post.setBlackout(1 - k);
    if (k >= 1) { trans = null; post.setBlackout(0); }
  }
}
function clearTransition() { trans = null; post.setBlackout(0); setSpaceFade(0); }

function applySpace() {
  post.setPalette(SPACE_PALETTE, [...GLOW, ...ATMO_GLOW]);
  post.setSky([]);
  post.setBackground(SPACE_BG);
  nightSky.visible = daySky.visible = true;
  uAux.value.w = 0; // the ship keeps its night colours up here
}
function setView(v) {
  view = v;
  spaceLift = orb && orb.stage === 2 && boosterRun !== "flyback" ? 0.9 : BOOSTER_H + 1.9;
  const space = v === "space";
  siteGroup.visible = !space;
  spaceGroup.visible = space;
  if (space) applySpace();
  else { camera.up.set(0, 1, 0); setTheme(themeName); }
  cam.pan = cam.yaw = 0;
  cam.snap = true;
}
function attachBooster() {
  groups.root.add(groups.booster);
  groups.booster.position.set(0, -BOOSTER_H, 0);
  groups.booster.quaternion.identity();
}
// how fast game time runs: real time near the ground and in burns, faster on the
// coasts, and slow enough to watch while the heat shield glows
function orbitWarpWant(o) {
  if (o.status !== "flying") return 1;
  const alt = altOf(o), phase = o.auto?.phase;
  if (o.phase === "pad" || alt < 1) return 1;
  if (view === "local") return 2;
  if (phase === "deorbit") return o.lit || Math.abs(o.pitch - 90) < 25 ? 1 : 5; // turning round, then a delicate burn
  if (o.lit || boosterRun === "flyback") return 4;
  if (o.deorbited) {
    const speed = Math.hypot(o.vu, o.vv), fast = keys.warp ? 2.5 : 1;
    if (Math.abs(o.w) > 4 && alt > ATMO + 12) return 4; // turning the belly forward
    if (alt > ATMO + 16) return 30 * fast;
    if (speed > 0.45) return 9 * fast;
    return alt > 6 ? 12 : 4; // falling through the lower air
  }
  return o.inOrbit ? (keys.warp ? 120 : 30) : keys.warp ? 40 : 10;
}
// eases between those, so nothing jumps
function orbitWarp(o, dt) {
  const want = orbitWarpWant(o);
  return orbWarp * Math.exp(Math.log(want / orbWarp) * (1 - Math.exp(-dt * (want < orbWarp ? 5 : 2))));
}

const basis = new THREE.Matrix4(), vNose = new THREE.Vector3(), vBelly = new THREE.Vector3(), vX = new THREE.Vector3(), vP = new THREE.Vector3();
// orient a group in space: +y along the nose, -z along the belly
function orientSpace(obj, nu, nv, bu, bv) {
  vNose.set(0, nv, -nu);
  vBelly.set(0, -bv, bu); // local +z is away from the belly
  vX.crossVectors(vNose, vBelly);
  basis.makeBasis(vX, vNose, vBelly);
  obj.quaternion.setFromRotationMatrix(basis);
}
const renderPos = (u, v, out) => out.set(0, v * KM, -u * KM);

function poseOrbitLocal(o, dt, now) {
  setSpaceFade(spaceFadeAt(altOf(o)));
  const lp = orbitLocal(o), az = Math.sin(o.pitch * D2R), ay = Math.cos(o.pitch * D2R);
  const comY = (lp.y + ay * COM_Y * U) / U, comZ = (lp.z + az * COM_Y * U) / U;
  const stack = o.stage === 1;
  if (!shipFreeze) {
    poseShip(comY, comZ, o.pitch);
    setFlaps(1.25, 1.25, 1.1, 1.1);
    groups.booster.visible = stack;
  }
  if (!armFreeze) setArms(0.85);
  scene.updateMatrixWorld(true);
  const altKm = Math.max(0, altOf(o)), thr = o.lit ? o.thr : 0, boomAge = uAux.value.z;
  if (!paused) stepPlume(dt, boomAge >= 0 ? 0 : thr, o.pitch, o.w, o.vv * 40, -o.vu * 40, Math.exp(-altKm / 8), smooth((altKm - 2) / 26));
  (stack ? groups.booster : groups.ship).localToWorld(tmpV.copy(engLocal));
  const baseU = lp.y / U - (stack ? BOOSTER_H : 0);
  const target = thr * (1 - smooth((baseU - OLM_TOP - 0.1) / 5));
  steam = target > steam ? lerp(steam, target, 1 - Math.exp(-dt * 2.5)) : lerp(steam, target, 1 - Math.exp(-dt * 0.3));
  if (boomAge >= 0) { uEng.value.copy(uBoom.value); uFx.value.set(3.8 * Math.exp(-boomAge * 1.2) + 0.35 * Math.exp(-boomAge * 0.35), 0, steam, 0); uEx.value.w = 0; }
  else {
    const surgeL = 1 + 0.3 * Math.max(0, plumeState.surge);
    uEng.value.copy(tmpV);
    uFx.value.set(Math.pow(thr, 1.15) * (stack ? 3.4 : 2.3) * surgeL * (0.9 + 0.1 * Math.sin(now * 41)), stack ? 0 : thr, steam, 0);
    uEx.value.w = stack ? thr : 0;
  }
  uAux.value.x = 0; uAux.value.y = lp.z / U;
  // camera: side on, framing the whole stack and the tower beside it
  stepPan(dt);
  const fit = portraitFit(camera.aspect);
  const dist = (11 + Math.min(7, comY * 0.03)) * ZOOMS[cam.zoom] * fit;
  want.set(0, Math.max(0.2, Math.max(1.6, comY - (stack ? BOOSTER_H * 0.5 : 0) + 0.5)), comZ);
  if (cam.snap) { cam.focus.copy(want); cam.dist = dist; cam.snap = false; }
  cam.focus.lerp(want, 1 - Math.exp(-dt * 5));
  cam.dist += (dist - cam.dist) * (1 - Math.exp(-dt * 2));
  camera.up.set(0, 1, 0);
  camera.position.copy(cam.focus).addScaledVector(panDir(CAM_DIR, WORLD_UP), cam.dist);
  camera.position.y = Math.max(camera.position.y, 0.25);
  shakeCamera(dt);
  camera.lookAt(cam.focus);
  setFov(34);
  const cd = camera.position.distanceTo(cam.focus);
  uFog.value.set(cd + 7, cd + 60);
}

const camOff = new THREE.Vector3(), rr = new THREE.Vector3(), tt = new THREE.Vector3();
// the ship is drawn far larger than the planet's scale, so it is lifted by its
// own drawn length: the stack and its plume never sink into the ground
let spaceLift = BOOSTER_H + 1.9;
function poseOrbitSpace(o, dt, now) {
  const a = attitude(o), alt = altOf(o), speed = Math.hypot(o.vu, o.vv);
  uSpace.value = 0;
  const liftWant = o.stage === 1 || boosterRun === "flyback" ? BOOSTER_H + 1.9 : 0.9;
  spaceLift += (liftWant - spaceLift) * (1 - Math.exp(-dt * 0.6));
  renderPos(o.u, o.v, vP);
  vP.addScaledVector(rr.copy(vP).normalize(), spaceLift);
  const reentering = o.deorbited && alt < ATMO + 14;
  if (!shipFreeze) {
    groups.root.position.copy(vP);
    orientSpace(groups.root, a.nu, a.nv, a.bu, a.bv);
    setFlaps(reentering ? 0.25 : 1.25, reentering ? 0.25 : 1.25, reentering ? 0.2 : 1.1, reentering ? 0.2 : 1.1);
    groups.booster.visible = o.stage === 1 || boosterRun === "flyback";
  }
  // the sun: over Starbase by day, behind the planet at night
  const sun = isDay() ? [0.45, 0.75, -0.48] : [0.45, -0.75, 0.48];
  uEx.value.set(...sun, 0);
  scene.updateMatrixWorld(true);
  const thr = o.lit ? o.thr : 0, stack = o.stage === 1, flyback = boosterRun === "flyback";
  const plasma = reentering ? smooth((speed - 0.2) / 0.9) * smooth((ATMO + 14 - alt) / 18) : 0;
  const boomAge = uAux.value.z, fbThr = flyback ? smooth((flybackT - 3) / 0.6) : 0;
  if (!paused) {
    if (flyback) {
      const bp = o.sep.pitch + (75 - o.sep.pitch) * smooth(flybackT / 3);
      const bw = plumeState.prevPitch === null ? 0 : wrapDeg(bp - plumeState.prevPitch) / Math.max(dt, 1e-3);
      stepPlume(dt, boomAge >= 0 ? 0 : fbThr, bp, bw, 0, 0, 0, 1);
    } else {
      const ak = Math.max(0, alt);
      stepPlume(dt, boomAge >= 0 ? 0 : thr, o.pitch, o.w, 0, 0, ak < ATMO ? Math.exp(-ak / 8) : 0, smooth((ak - 2) / 26));
    }
  }
  (stack ? groups.booster : groups.ship).localToWorld(tmpV.copy(engLocal));
  if (boomAge >= 0) { uEng.value.copy(uBoom.value); uFx.value.set(3.4 * Math.exp(-boomAge * 1.2), 0, 0, 0); }
  else {
    uEng.value.copy(tmpV);
    uFx.value.set(Math.pow(thr, 1.15) * 2.2, stack ? 0 : thr, 0, plasma);
    uEx.value.w = stack ? thr : fbThr;
  }
  // the spent booster drops back, swings round and burns for home. (Drawn far
  // larger than the planet's scale, so its distance from the ship is staged)
  if (flyback) {
    const turn = smooth(flybackT / 3), gap = 0.15 + Math.min(1, flybackT / 8) * 0.4 + 0.09 * flybackT * flybackT;
    const ba = attitude(o, o.u, o.v, o.sep.pitch + (75 - o.sep.pitch) * turn);
    vNose.set(0, a.nv, -a.nu);
    // it starts right under the ship, then slides back along the ground track
    boosterC.copy(vP).addScaledVector(vNose, -(BOOSTER_H - BOOSTER_COM)).addScaledVector(tt.set(0, -o.u, -o.v).normalize(), -gap);
    orientSpace(groups.booster, ba.nu, ba.nv, ba.bu, ba.bv);
    groups.booster.position.copy(boosterC).addScaledVector(vNose, -BOOSTER_COM);
  }
  // camera: beside the ship with the local horizon level; MAP shows the whole planet
  const fit = portraitFit(camera.aspect), r = Math.hypot(o.u, o.v);
  rr.copy(vP).normalize();
  tt.set(0, -o.u / r, -o.v / r);
  const map = cam.zoom === 2 && !flyback;
  // frame the whole stack (and its plume) while the booster is on, the ship after
  // both of them as they part, then the booster
  if (flyback) want.copy(vP).lerp(boosterC, 0.5 + 0.5 * smooth((flybackT - 3) / 3)).addScaledVector(rr, 0.3);
  else if (map) want.set(0, 0, 0);
  else if (stack) want.copy(vP).addScaledVector(vNose.set(0, a.nv, -a.nu), -1.4).addScaledVector(rr, 0.3);
  // the higher you are, the more the camera looks down to keep the horizon in view
  else want.copy(vP).addScaledVector(rr, 1.0 - Math.min(1.8, alt * KM * 0.4));
  stepPan(dt);
  const dist = SPACE_ZOOMS[flyback ? 0 : cam.zoom] * fit * ((stack || flyback) && !map ? 1.35 : 1);
  if (cam.snap) { cam.focus.copy(want); cam.dist = dist; cam.snap = false; }
  cam.focus.lerp(want, 1 - Math.exp(-dt * 6));
  cam.dist += (dist - cam.dist) * (1 - Math.exp(-dt * 2.5));
  if (map) { camOff.set(1, 0.08, 0).normalize(); camera.up.set(0, 1, 0); }
  else { camOff.set(0.94, 0, 0).addScaledVector(rr, 0.13).addScaledVector(tt, -0.34).normalize(); camera.up.copy(rr); }
  camera.position.copy(cam.focus).addScaledVector(panDir(camOff, camera.up), cam.dist);
  shakeCamera(dt);
  camera.lookAt(cam.focus);
  setFov(34);
  uFog.value.set(1e4, 2e4);
}
function shakeCamera(dt) {
  if (cam.shake <= 0) return;
  camera.position.x += (Math.random() - 0.5) * cam.shake;
  camera.position.y += (Math.random() - 0.5) * cam.shake;
  cam.shake = Math.max(0, cam.shake - dt * 0.5);
}

function orbitSummary(o) {
  return { status: o.status, reason: o.reason, t: o.t, fuel: o.fuel2, fuel0: o.fuel2_0, maxAlt: o.maxAlt * 1000, mission: MISSIONS.orbit, diff: DIFFICULTY[cur.diff], missionKey: "orbit" };
}
// below 2.4 km the ship is handed to the landing physics for the catch
function startHandoff(o) {
  const h = handoff(o);
  if (!h.ok) {
    if (trans) trans = { t: 0, phase: "in" };
    o.status = "missed";
    o.reason = h.err > 0 ? `Came down ${h.err.toFixed(0)} km short of Starbase, out in the Gulf (limit ±${o.d.window} km)` : `Came down ${(-h.err).toFixed(0)} km past Starbase, inland (limit ±${o.d.window} km)`;
    o.done = true;
    endTimer = 1.6;
    return;
  }
  const mission = { ...MISSIONS.descent, label: MISSIONS.orbit.label, start: h.start, tank: h.tank };
  game = newGame(mission, DIFFICULTY[cur.diff]);
  game.missionKey = "orbit"; game.diffKey = cur.diff;
  game.orbit = { err: h.err, t: o.t };
  resetFacilities(); // the tower is rebuilt if the booster brought it down
  attachBooster();
  groups.booster.visible = false;
  setView("local");
  trans = { t: 0, phase: "in" }; // dissolve in over Starbase
  beams.descent.visible = true;
  steam = 0; acc = 0; caughtAt = -1; endTimer = 0;
  ui.showFlight(game);
  ui.toast(`STARBASE · ${Math.abs(h.err).toFixed(0)} KM ${h.err > 0 ? "SHORT" : "LONG"}`);
}

// the booster's own flight: placed from its centre of mass, as poseShip does
const BOOSTER_COM = BOOSTER_RETURN.veh.com, boosterC = new THREE.Vector3();
function poseBooster(g, bounce) {
  const b = groups.booster;
  b.quaternion.setFromAxisAngle(X, g.pitch * D2R);
  b.position.set(0, g.y / U + bounce, g.z / U).sub(offs.set(0, BOOSTER_COM, 0).applyQuaternion(b.quaternion));
}
function flyShip(dt) {
  const o = orb;
  for (let left = dt; left > 1e-9 && o.status === "flying"; left -= 0.03) orbitStep(o, autopilot(o), Math.min(0.03, left), 1);
  o.events.length = 0;
}
// the booster is back over Starbase: the player lands it
function startBoosterLanding() {
  boosterRun = "landing";
  resetPlume();
  game = newGame({ ...BOOSTER_RETURN, tank: boosterTank(orb) }, DIFFICULTY[cur.diff]);
  game.missionKey = "orbit"; game.diffKey = cur.diff; game.booster = true;
  setView("local");
  groups.root.visible = false;
  groups.booster.visible = true;
  trans = { t: 0, phase: "in" };
  beams.descent.visible = true;
  steam = 0; acc = 0; caughtAt = -1; endTimer = 0;
  ui.showFlight(game);
  ui.toast("LAND THE BOOSTER");
}
// landed or lost: back to Starship, still flying itself
function returnToShip(g) {
  boosterRun = "done";
  boosterScore = g.status === "caught" ? g.result.score : null;
  orb.fuel1 = boosterScore === null ? 0 : boosterLeft(g);
  orb.boosterNote = boosterScore === null ? " (lost)" : " (home)";
  game = null;
  resetFacilities();
  attachBooster();
  groups.booster.visible = false;
  groups.root.visible = true;
  beams.descent.visible = false;
  uAux.value.z = -1;
  uEx.value.w = 0;
  steam = 0; acc = 0; caughtAt = -1; endTimer = 0;
  cam.shake = 0;
  orbPredAt = 0;
  stickEnd();
  setView("space");
  trans = { t: 0, phase: "in" };
  ui.showOrbit(orb);
  ui.toast("BACK TO STARSHIP");
}

function frameOrbit(dt, now, draw = true) {
  const o = orb;
  if (!paused && o.status === "flying") {
    orbWarp = orbitWarp(o, dt);
    let left = dt * orbWarp;
    while (left > 1e-9 && o.status === "flying") {
      const h = Math.min(left, o.lit || altOf(o) < ATMO ? 0.03 : 0.25);
      orbitStep(o, autopilot(o), h, orbWarp);
      left -= h;
      if (o.deorbited && altOf(o) < HANDOFF_ALT) break;
    }
    for (const ev of o.events.splice(0)) ui.toast(ORB_EVENTS[ev] || ev);
    if (o.sep && !boosterRun && view === "space") {
      scene.attach(groups.booster);
      boosterRun = "flyback";
      flybackT = 0;
    }
  }
  touch?.setAuto(true);
  touch?.setWarp(o.status === "flying" && !o.lit && altOf(o) > 10 && boosterRun !== "flyback");
  if (boosterRun === "flyback" && !paused) {
    flybackT += dt;
    if (flybackT > 3) o.fuel1 = Math.max(0, o.fuel1 - dt); // the burn for home: about six seconds of it
    if (flybackT > 8.5) beginTransition(null);
    if (flybackT > 9) { startBoosterLanding(); return frameGame(0, now, draw); }
  }
  if (o.status === "flying" && o.deorbited && altOf(o) < HANDOFF_ALT) {
    startHandoff(o);
    if (game) return frameGame(dt, now, draw);
  }
  if (view === "local" && altOf(o) > 5.6 && o.status === "flying") beginTransition("space");
  // coming home: dissolve out just above the hand-off to Starbase
  if (view === "space" && o.deorbited && altOf(o) < HANDOFF_ALT + Math.hypot(o.vu, o.vv) * orbWarp * 0.4 && o.status === "flying") beginTransition(null);
  // a failed ascent falling back: back to the launch view before it hits the ground
  if (view === "space" && !o.inOrbit && altOf(o) < 4.5 && o.status === "flying") beginTransition("local");
  // predictions for the HUD and the map, a few times a second
  if (now > orbPredAt || orbPredAt - now > 1) {
    orbPredAt = now + 0.25;
    orbInfo.err = o.inOrbit ? landingError(o) : null;
    const el = elements(o);
    orbInfo.path = predictPath(o, o.inOrbit && Number.isFinite(el.period) ? el.period * 1.02 : 1200, 160);
  }
  orbInfo.el = elements(o);
  orbInfo.warp = orbWarp;
  orbInfo.guide = o.deorbited ? reentryPitch(o) : o.inOrbit ? (o.swept > 200 ? 90 : -90) : guidePitch(o);
  orbInfo.view = view;
  if (view === "local") poseOrbitLocal(o, dt, now); else poseOrbitSpace(o, dt, now);
  if (o.status === "crashed" && !o.done) {
    o.done = true;
    endTimer = 2.7;
    if (view === "local") crashFx(tmpV.set(0, Math.max(0.05, o.boomAt[1] / U), o.boomAt[0] / U).clone(), o.hit, orbitLocal(o).z / U, [0, o.vv * 40, -o.vu * 40]);
    else crashFx(groups.root.position.clone(), null, 0, [0, 0, 0], true);
    uEng.value.copy(uBoom.value);
    uFx.value.set(3.8, 0, view === "local" ? steam : 0, 0);
    uEx.value.w = 0;
  }
  touch?.setThr(o.lit ? o.thr : 0);
  if (!paused) { if (uAux.value.z >= 0) uAux.value.z += dt; updateShatter(dt); updateTransition(dt); }
  ui.updateOrbit(o, orbInfo);
  const [h, urgent] = paused ? [touchMode ? "PAUSED · tap ▶ to resume" : "PAUSED · P to resume", false] : coachOrbit(o, orbInfo);
  ui.hint(h, urgent);
  if (o.status !== "flying" && !paused && mode === "play") {
    endTimer -= dt;
    if (endTimer <= 0) { setMode("result"); ui.showResult(orbitSummary(o)); touch?.show(false); }
  }
  if (draw) render(now);
}

// what the computer is doing during the orbital flight
function coachOrbit(o, info) {
  if (o.status !== "flying") return [null];
  if (boosterRun === "flyback") return ["BOOSTER RETURN · turning round and burning for the launch site · you land it next", false];
  if (o.phase === "pad") return [`Liftoff in ${Math.max(1, Math.ceil(LIFTOFF_T - o.t))}`, false];
  const faster = touchMode ? "" : " · hold F to speed up";
  if (!o.inOrbit || o.auto?.phase === "ascent") return ["AUTOPILOT · full throttle to orbit", false];
  if (!o.deorbited) return [`AUTOPILOT · in orbit, ${Math.round(o.swept)}° of 360° round${o.lit ? " · braking to come home" : faster}`, false];
  return [`AUTOPILOT · coming home · you land Starship next${faster}`, false];
}

// ---------------------------------------------------------------- frame
const comV = new THREE.Vector3();
function render(t) {
  uTime.value = t;
  scene.updateMatrixWorld(true);
  uCam.value.copy(camera.position);
  skyGroup.position.copy(camera.position);
  for (const m of meshes) m.updateVersion();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  camera.updateMatrixWorld();
  post.setCamera(camera);
  post.render(renderer, rt.texture, state.quant, state.dither);
}

function frameAttract(dt) {
  attractT += dt;
  if (attractT > T_END) attractT = 0;
  const t = attractT, f = flightState(t);
  if (t < 0.05) { steam = 0; resetPlume(); }
  const wDeg = plumeState.prevPitch === null ? 0 : wrapDeg(f.pitch - plumeState.prevPitch) / Math.max(dt, 1e-3);
  const rollW = plumeState.prevPitch === null ? 0 : (f.roll - plumeState.prevRoll) / Math.max(dt, 1e-3);
  plumeState.prevRoll = f.roll;
  stepPlume(dt, f.throttle, f.pitch, wDeg, f.vel[1], f.vel[2], 1, 0, rollW);
  comV.fromArray(f.com);
  poseShip(comV.y, comV.z, f.pitch, f.roll);
  setFlaps(f.fwdL, f.fwdR, f.aftL, f.aftR);
  setArms(f.arms, f.bounce);
  scene.updateMatrixWorld(true);
  groups.ship.localToWorld(tmpV.copy(engLocal));
  uEng.value.copy(tmpV);
  const baseY = groups.root.position.y;
  const target = f.throttle * (1 - smooth((baseY - 0.8) / 4));
  steam = target > steam ? lerp(steam, target, 1 - Math.exp(-dt * 2.5)) : lerp(steam, target, 1 - Math.exp(-dt * 0.35));
  const surgeL = 1 + 0.3 * Math.max(0, plumeState.surge);
  uFx.value.set(Math.pow(f.throttle, 1.15) * 2.3 * surgeL * (0.9 + 0.1 * Math.sin(t * 41)), f.throttle, steam, f.plasma);
  uAux.value.set(0, CATCH[2], -1, isDay() ? 1 : 0);
  attractCamera(t, comV);
  uFog.value.set(camera.position.distanceTo(comV) + 6, camera.position.distanceTo(comV) + 55);
  render(t);
}

function frameGame(dt, now, draw = true) {
  const g = game;
  if (!paused) {
    const canWarp = g.mission.id === "descent" && !g.lit && shipPoints(g).base[1] > 900 && g.status === "flying";
    touch?.setWarp(canWarp);
    const warp = keys.warp && canWarp ? 3 : 1;
    const input = flightInput();
    if (burnPulse > 0) burnPulse -= dt;
    if (g.booster) flyShip(dt * warp); // Starship keeps climbing meanwhile
    acc += dt * warp;
    while (acc >= DT) {
      const was = g.status;
      physicsStep(g, input, DT);
      acc -= DT;
      if (was === "flying" && g.status !== "flying") {
        endTimer = g.status === "crashed" ? 2.7 : 1.8;
        if (g.status === "crashed") {
          if (g.booster) poseBooster(g, 0); else poseShip(g.y / U, g.z / U, g.pitch, 0);
          crashFx(new THREE.Vector3(0, Math.max(0.05, g.boomAt[1] / U), g.boomAt[0] / U), g.hit, g.z / U, [0, g.vy / U, g.vz / U]);
        }
        if (g.status === "caught") { caughtAt = now; ui.toast("CAUGHT!"); }
        if (g.status === "caught" && g.missionKey === "orbit" && !g.booster) {
          // around the world and back into the arms
          const bonus = Math.round(1500 + 600 * (1 - Math.min(1, Math.abs(g.orbit.err) / ORBIT_DIFF[g.diffKey].window)));
          g.result.score += bonus + (boosterScore || 0);
          g.reason = `Once around the planet and caught · orbit bonus +${bonus}${boosterScore ? ` · booster caught +${boosterScore}` : " · booster lost"}`;
        }
        if (g.status === "landed") ui.toast("TOUCHDOWN");
        break;
      }
    }
    for (const ev of g.events.splice(0)) ui.toast({ ignite: "IGNITION", flameout: "FLAMEOUT · NO FUEL" }[ev] || ev);
  }

  // pose (once blown up, the vehicle's groups stay where it crashed while its members fly apart)
  let bounce = 0, roll = 0;
  if (caughtAt >= 0) { const k = now - caughtAt; bounce = -0.018 * Math.exp(-2.6 * k) * Math.sin(k * 9); roll = 1.2 * Math.exp(-0.7 * k) * Math.sin(k * 2.3); }
  if (!shipFreeze) {
    if (g.booster) poseBooster(g, bounce);
    else poseShip(g.y / U + bounce, g.z / U, g.pitch, roll);
    // flaps: steering on the glide, folded for the burn
    flapAnim += ((g.lit || g.grounded ? 1 : 0) - flapAnim) * Math.min(1, dt * 1.5);
    const steer = g.w / 30;
    const fwd = lerp(0.22 + 0.3 * steer, 1.25, flapAnim), aft = lerp(0.2 - 0.3 * steer, 1.1, flapAnim);
    setFlaps(fwd, fwd, aft, aft);
  }
  // once the chopsticks have broken, they stay where they broke
  if (!armFreeze) setArms(g.mission.id === "descent" ? g.arms : 0.85, bounce + vehOf(g).armTop - ARM_TOP);
  touch?.setAuto(false);
  touch?.setThr(g.lit ? g.thr : 0);

  scene.updateMatrixWorld(true);
  const thr = g.lit ? g.thr : 0;
  const speed = Math.hypot(g.vz, g.vy);
  const p = shipPoints(g);
  const baseU = p.base[1] / U;
  const ground = g.mission.id === "descent" && Math.abs(g.z / U - CATCH[2]) < OLM_R ? OLM_TOP : 0;
  const target = thr * (1 - smooth((baseU - ground - 0.2) / 4));
  steam = target > steam ? lerp(steam, target, 1 - Math.exp(-dt * 2.5)) : lerp(steam, target, 1 - Math.exp(-dt * 0.35));
  const boomAge = uAux.value.z;
  const altM = Math.max(0, p.base[1]);
  if (!paused) {
    stepPlume(dt, boomAge >= 0 ? 0 : thr, g.pitch, g.status === "flying" ? g.w : 0, g.vy / U, g.vz / U, Math.exp(-altM / 8000), smooth((altM - 2500) / 15000));
    updateShatter(dt);
    updateTransition(dt);
  }
  (g.booster ? groups.booster : groups.ship).localToWorld(tmpV.copy(engLocal));
  setSpaceFade(g.missionKey === "orbit" ? spaceFadeAt(p.base[1] / 1000) : 0);
  if (boomAge >= 0) {
    if (!paused) uAux.value.z += dt;
    uEng.value.copy(uBoom.value);
    uFx.value.set(3.8 * Math.exp(-boomAge * 1.25) + 0.35 * Math.exp(-boomAge * 0.35), 0, steam, 0);
    uEx.value.w = 0;
  } else {
    const surgeL = 1 + 0.35 * Math.max(0, plumeState.surge);
    uEng.value.copy(tmpV);
    uFx.value.set(Math.pow(thr, 1.15) * (g.booster ? 3.1 : 2.3) * surgeL * (0.9 + 0.1 * Math.sin(now * 41) * Math.sin(now * 17)), g.booster ? 0 : thr, steam, g.booster ? 0 : smooth((speed - 105) / 50));
    uEx.value.w = g.booster ? thr : 0;
  }
  uAux.value.x = 0; uAux.value.y = p.base[0] / U;

  if (g.status === "crashed" && g.boomAt) comV.set(0, Math.max(0.35, g.boomAt[1] / U), (g.z * 0.4 + g.boomAt[0] * 0.6) / U);
  else comV.set(0, g.y / U, g.z / U);
  gameCamera(g, dt, comV);
  const cd = camera.position.distanceTo(comV);
  uFog.value.set(cd + 7, cd + 60);

  ui.update(g);
  const [h, urgent] = paused ? [touchMode ? "PAUSED · tap ▶ to resume" : "PAUSED · P to resume", false] : coach(g);
  ui.hint(h, urgent);

  if (g.status !== "flying" && endTimer > 0 && !paused) {
    endTimer -= dt;
    if (endTimer <= 0) {
      if (g.booster) beginTransition(null);
      else { setMode("result"); ui.showResult(g); touch?.show(false); }
    }
  }
  if (g.booster && g.status !== "flying" && endTimer <= 0 && trans?.phase === "hold") { returnToShip(g); return frameOrbit(0, now, draw); }
  if (draw) render(now);
}

function frame(ms) {
  const now = ms / 1000;
  const dt = Math.min(0.05, Math.max(0, now - (lastTime || now)));
  lastTime = now;
  if (mode === "menu") frameAttract(dt);
  else if (mode === "play" || mode === "result") (orb && !game ? frameOrbit : frameGame)(dt, now);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- start
resize();
const loaded = showLoading("assembling Starship, the tower and the pads…");
await new Promise((r) => setTimeout(r, 30));
build();
warmUpShatter();
loaded();

// day or night: shaders, palette, sky and sun/moon all follow one switch
function setTheme(name, announce = false) {
  themeName = THEMES[name] ? name : "night";
  const th = THEMES[themeName];
  uAux.value.w = isDay() ? 1 : 0;
  post.setPalette(surfacePalette(th), [...GLOW, ...th.sky, th.fog]);
  post.setSky(th.sky);
  post.setBackground(th.sky[th.sky.length - 1]);
  nightSky.visible = !isDay();
  daySky.visible = isDay();
  try { localStorage.setItem("starship-time", themeName); } catch {}
  ui?.setTime(themeName);
  touch?.setTime(themeName);
  if (view === "space") applySpace();
  else setSpaceFade(uSpace.value);
  if (announce) ui?.toast(isDay() ? "☀ DAY" : "☾ NIGHT");
}
const toggleTheme = () => setTheme(isDay() ? "night" : "day", true);
setTheme(params.get("time") || (() => { try { return localStorage.getItem("starship-time"); } catch { return null; } })() || "night");

ui = createUI({
  missions: MISSIONS, difficulties: DIFFICULTY,
  time: () => themeName,
  onTime: (name) => setTheme(name, true),
  onStart: (m, d) => startGame(m, d),
  onRetry: () => startGame(cur.mission, cur.diff),
  onNext: () => startGame(nextMission(cur.mission), cur.diff),
  onMenu: () => toMenu(),
});
// phones and tablets get on-screen buttons; a first touch turns them on too
const enableTouch = () => {
  if (touchMode) return;
  touchMode = true;
  document.documentElement.classList.add("touch");
  touch = createTouchControls({
    keys,
    onBurn: () => { burnPulse = BURN_PULSE; },
    onPause: () => mode === "play" && togglePause(),
    onCamera: () => mode === "play" && cycleCamera(),
    onRestart: () => (game || orb) && startGame(cur.mission, cur.diff),
    onMenu: () => toMenu(),
    onTime: () => toggleTheme(),
  });
  touch.setTime(themeName);
  ui.setTouch(true);
  if (mode === "play") touch.show(true);
};
if (isTouchDevice()) enableTouch();
window.addEventListener("touchstart", enableTouch, { once: true, passive: true });
toMenu();
const auto = params.get("play");
if (auto && MISSIONS[auto]) startGame(auto, params.get("diff") === "pilot" ? "pilot" : "cadet");
// debugging: advance the game by `seconds` with keys held, independent of
// animation frames (which stop when the tab is hidden)
let vnow = 0;
const tick = async (seconds, held = {}) => {
  Object.assign(keys, { burn: false, left: false, right: false, warp: false, panUp: false, panDown: false, panLeft: false, panRight: false, steer: 0 }, held);
  const n = Math.max(1, Math.round(seconds * 60));
  const run = (d, draw) => (mode === "menu" ? frameAttract(d) : (orb && !game ? frameOrbit : frameGame)(d, vnow, draw));
  for (let i = 0; i < n; i++) { vnow += 1 / 60; run(1 / 60, i >= n - 1); }
  // Spark sorts asynchronously: give it a few drawn frames to catch up
  for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 30)); run(0, true); }
  if (orb && !game) return { t: +orb.t.toFixed(1), alt: +altOf(orb).toFixed(2), speed: +Math.hypot(orb.vu, orb.vv).toFixed(3), pitch: +orb.pitch.toFixed(1), stage: orb.stage, thr: +orb.thr.toFixed(2), lit: orb.lit, phase: orb.phase, swept: +orb.swept.toFixed(1), status: orb.status, reason: orb.reason, view, warp: orbWarp };
  const g = game;
  return g && { t: +g.t.toFixed(2), z: +g.z.toFixed(1), y: +g.y.toFixed(1), vz: +g.vz.toFixed(1), vy: +g.vy.toFixed(1), pitch: +g.pitch.toFixed(1), thr: +g.thr.toFixed(2), lit: g.lit, fuel: +(g.fuel / g.fuel0).toFixed(2), status: g.status, reason: g.reason };
};
window.game = { debug: { groups, uEx, uFx, uAux, camera, scene, shatters, get debris() { return debris[0] || null; }, debrisList: debris }, get state() { return game; }, get orbit() { return orb; }, keys, start: startGame, menu: toMenu, get mode() { return mode; }, tick };
requestAnimationFrame(frame);
