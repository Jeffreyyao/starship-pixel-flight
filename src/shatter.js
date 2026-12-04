// Facilities and vehicles breaking apart on a crash. Pure functions, no
// three.js (scene units, world space), so every breakup can be checked headlessly.
//
// A structure or rocket is a set of rigid members (truss bars, slabs, curved
// hull ring panels, heat-shield tile sections, flaps, Raptor bells), each known
// by a few points on its surface.
//   - On a facility, the joints nearest the impact give way and those members
//     are thrown clear, while what stands above tips over about its far face
//     until the crushed joint lets go, falls as one piece and breaks on landing.
//   - On Starship or Super Heavy, the propellant tanks rupture radially outward
//     while the impact crushes the hull; panels, flaps and engine bells peel
//     away with the vehicle's momentum, and an intact far end (such as the
//     nosecone on a hard tail-first landing) tumbles clear as one hulk and
//     smashes into panels when it hits the ground.
//
// A loose member is a rigid body made of its points, moved as particles and
// pulled back onto the best-fitting rigid shape each step (shape matching),
// so pieces tumble, bounce on land or splash into the sea, and come to rest.

import { mulberry32 } from "./engine/noise.js";

export const GRAV = 2.5; // scene units/s²: sooner than real gravity at this scale
const H = 1 / 180; // the physics step
const BOUNCE = 0.22; // share of its fall a point keeps after bouncing
const SLIDE = 0.4; // share of its slide a point loses on touching the ground
const SETTLE = 0.03; // share of its motion a member loses per step on the ground
const RELEASE = 0.55; // rad the toppling part tips before the crushed joint lets go
const NUDGE = 0.25; // rad/s the impact starts the toppling part at
const SLEEP = 0.06; // scene units/s: slower than this on the ground, a member is at rest
const TURN = 0.3; // rad/s: ... and hardly turning
const VMAX = 10; // scene units/s: the most any point may move at

const STAND = 0, FREE = 1, GROUP = 2;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const RM = new Float64Array(9), A = new Float64Array(9);

function initShatter(members, hit, seed = 5) {
  const n = members.length, per = members[0].pts.length, N = n * per;
  const s = {
    n, per, hit, rnd: mulberry32(seed), active: true, acc: 0, age: 0, one: [0], none: [0, 0, 0],
    floor: hit.floor || null, water: hit.water || null, zeroG: !!hit.space,
    // each point: where it is (P), where it was a step ago (PP, so its
    // velocity), and where it started relative to the middle of its member's
    // points (Q). C0 is the member's centre, D where that sits among its points.
    P: new Float32Array(N * 3), PP: new Float32Array(N * 3), Q: new Float32Array(N * 3), QG: new Float32Array(N * 3), C0: new Float32Array(n * 3), D: new Float32Array(n * 3),
    state: new Uint8Array(n), awake: new Uint8Array(n), touch: new Float32Array(n), scorch: new Float32Array(n),
    // each loose member's rigid transform, and the one a step ago
    pos: new Float32Array(n * 3), q: new Float32Array(n * 4), x: new Float32Array(n * 7), ppos: new Float32Array(n * 3), pq: new Float32Array(n * 4),
    // the toppling or falling hulk: its members, and how far it has tipped
    group: [], phase: 0, theta: 0, w: NUDGE,
    hinge: [0, 0, 0], cc0: [0, 0, 0], gpos: [0, 0, 0], gq: [0, 0, 0, 1],
  };
  const { P, PP, Q, C0, D } = s;
  for (let m = 0; m < n; m++) {
    const { c, pts } = members[m], cm = [0, 0, 0];
    for (const p of pts) for (let k = 0; k < 3; k++) cm[k] += p[k] / per;
    for (let k = 0; k < 3; k++) { C0[m * 3 + k] = c[k]; D[m * 3 + k] = c[k] - cm[k]; }
    for (let j = 0; j < per; j++) {
      const o = (m * per + j) * 3;
      for (let k = 0; k < 3; k++) { P[o + k] = PP[o + k] = pts[j][k]; Q[o + k] = pts[j][k] - cm[k]; }
    }
    s.x.set([c[0], c[1], c[2], 0, 0, 0, 1], m * 7);
    s.pos[m * 3] = s.ppos[m * 3] = c[0]; s.pos[m * 3 + 1] = s.ppos[m * 3 + 1] = c[1]; s.pos[m * 3 + 2] = s.ppos[m * 3 + 2] = c[2];
    s.q[m * 4 + 3] = s.pq[m * 4 + 3] = 1;
  }
  return s;
}

function buildGroupCenter(s) {
  let count = 0;
  for (const m of s.group) for (let j = m * s.per; j < (m + 1) * s.per; j++, count++) for (let k = 0; k < 3; k++) s.cc0[k] += s.P[j * 3 + k];
  for (let k = 0; k < 3; k++) s.gpos[k] = s.cc0[k] /= count;
  for (const m of s.group) for (let j = m * s.per; j < (m + 1) * s.per; j++) for (let k = 0; k < 3; k++) s.QG[j * 3 + k] = s.P[j * 3 + k] - s.cc0[k];
}

// members: [{ c: [x, y, z], pts: [[x, y, z], ...], ride? }] at rest, in world
// space; ride joins the toppling part wherever it is (the chopsticks ride
// down with the tower). hit: { p: the impact point, v: the ship's velocity,
// blast, speed, topple: radius of the part that topples, axis: [x, z] it
// stands on, hinge: half its depth, dir: +1 or -1, the way it falls, and
// shock: how hard the landing throws its members (1; less for heavy ones) }
export function newShatter(members, hit) {
  const s = initShatter(members, hit, 5), { P, C0, per, n } = s;

  // what gives way at once, and what is left standing above it
  const [px, py, pz] = hit.p, rnd = s.rnd, r = () => rnd() - 0.5;
  for (let m = 0; m < n; m++) {
    let d = 1e9, top = -1e9;
    for (let j = m * per; j < (m + 1) * per; j++) {
      const o = j * 3;
      d = Math.min(d, Math.hypot(P[o] - px, P[o + 1] - py, P[o + 2] - pz));
      top = Math.max(top, P[o + 1]);
    }
    const near = hit.blast > 0 ? 1 - smooth(hit.blast * 0.3, hit.blast, d) : 0;
    if (near > 0 && rnd() < near ** 1.5) {
      // thrown off the impact, carried a little with the ship, and spun
      const dx = C0[m * 3] - px + r(), dy = C0[m * 3 + 1] - py + r() + 0.5, dz = C0[m * 3 + 2] - pz + r();
      const l = Math.hypot(dx, dy, dz) || 1, sp = (0.6 + 1.8 * rnd()) * near * hit.speed;
      const spin = (2 + 7 * rnd()) * near;
      let wx = r(), wy = r(), wz = r();
      const wl = Math.hypot(wx, wy, wz) || 1;
      addVelocity(s, m, [(dx / l) * sp + hit.v[0] * 0.2, (dy / l) * sp + hit.v[1] * 0.2, (dz / l) * sp + hit.v[2] * 0.2], [(wx / wl) * spin, (wy / wl) * spin, (wz / wl) * spin]);
      s.state[m] = FREE;
      s.awake[m] = 1;
    } else if (members[m].ride || (hit.topple > 0 && top > py - 0.04 && Math.hypot(C0[m * 3] - hit.axis[0], C0[m * 3 + 2] - hit.axis[1]) < hit.topple)) {
      s.state[m] = GROUP;
      s.group.push(m);
    }
  }
  if (s.group.length) {
    buildGroupCenter(s);
    // it tips over the bottom of its far face
    s.hinge = [hit.axis[0], py, hit.axis[1] - hit.dir * hit.hinge];
    s.phase = 1;
  }
  writeTransforms(s);
  return s;
}

// Starship or Super Heavy breaking apart on a crash.
// crash: { p: impact world point, v: vehicle velocity (scene units/s),
// base: aft engine-plane world point, nose: nose-tip world point,
// space?: zero-G orbital breakup, floor?: (x,z)=>y, water?: (x,z)=>bool }
export function newShipWreck(members, crash) {
  const hit = { ...crash, shock: crash.shock ?? 1.15 };
  const s = initShatter(members, hit, crash.seed ?? 19), { P, PP, QG, C0, per, n } = s;
  const rnd = s.rnd, r = () => rnd() - 0.5;

  if (s.zeroG) {
    // orbital breakup (e.g. reentry burnup): radial burst and slow tumble in vacuum
    const mc = [0, 0, 0];
    for (let m = 0; m < n; m++) for (let k = 0; k < 3; k++) mc[k] += C0[m * 3 + k] / n;
    const [vx0, vy0, vz0] = crash.v || [0, 0, 0];
    for (let m = 0; m < n; m++) {
      const dx = C0[m * 3] - mc[0] + r() * 0.25, dy = C0[m * 3 + 1] - mc[1] + r() * 0.25, dz = C0[m * 3 + 2] - mc[2] + r() * 0.25;
      const l = Math.hypot(dx, dy, dz) || 1, sp = 0.22 + 0.85 * rnd(), spin = 1.2 + 4.5 * rnd();
      const wx = r(), wy = r(), wz = r(), wl = Math.hypot(wx, wy, wz) || 1;
      addVelocity(s, m, [(dx / l) * sp + vx0, (dy / l) * sp + vy0, (dz / l) * sp + vz0], [(wx / wl) * spin, (wy / wl) * spin, (wz / wl) * spin]);
      s.state[m] = FREE; s.awake[m] = 1;
      s.scorch[m] = 0.25 + 0.55 * rnd();
    }
    writeTransforms(s);
    return s;
  }

  const [px, py, pz] = crash.p, [vx0, vy0, vz0] = crash.v || [0, 0, 0];
  const base = crash.base || [px, py, pz], nose = crash.nose || [px, py + 2, pz];
  const abx = nose[0] - base[0], aby = nose[1] - base[1], abz = nose[2] - base[2];
  const ab2 = abx * abx + aby * aby + abz * abz || 1;
  const uOf = (x, y, z) => Math.max(0, Math.min(1, ((x - base[0]) * abx + (y - base[1]) * aby + (z - base[2]) * abz) / ab2));
  const uHit = uOf(px, py, pz);
  // when one end of an upright or tilted ship hits first, the opposite end (e.g.
  // the nosecone + forward flaps on a hard landing) stays joined until it slams down
  const canHulk = Math.abs(nose[1] - base[1]) > 0.45;
  const hulkCandidates = [];

  // ground slam converts downward speed into outward radial scatter across the pad
  const groundSlam = py < 0.85 ? Math.min(0.85, Math.max(0, -vy0) * 0.24) : 0;
  const airVy = py >= 0.85 ? Math.max(-1.2, vy0 * 0.35) : Math.max(0, vy0 * 0.25);

  for (let m = 0; m < n; m++) {
    const cx = C0[m * 3], cy = C0[m * 3 + 1], cz = C0[m * 3 + 2];
    const u = uOf(cx, cy, cz);
    let lowY = 1e9, dP = 1e9;
    for (let j = m * per; j < (m + 1) * per; j++) {
      const o = j * 3;
      lowY = Math.min(lowY, P[o + 1]);
      dP = Math.min(dP, Math.hypot(P[o] - px, P[o + 1] - py, P[o + 2] - pz));
    }
    const fy = s.water?.(cx, cz) ? 0 : s.floor ? s.floor(cx, cz) : 0;
    const farEnd = uHit < 0.55 ? u > 0.69 : u < 0.25;
    if (canHulk && farEnd && dP > 0.55 && lowY > fy + 0.18) {
      hulkCandidates.push(m);
      continue;
    }
    // outward radial burst from the hull centreline + blast from the impact point
    const ax = base[0] + abx * u, ay = base[1] + aby * u, az = base[2] + abz * u;
    let rx = cx - ax, ry = cy - ay, rz = cz - az, rl = Math.hypot(rx, ry, rz);
    if (rl < 0.02) { rx = r(); ry = r() * 0.4; rz = r(); rl = Math.hypot(rx, ry, rz) || 1; }
    rx /= rl; ry /= rl; rz /= rl;
    let hx = cx - px, hy = cy - py, hz = cz - pz, hl = Math.hypot(hx, hy, hz) || 1;
    hx /= hl; hy /= hl; hz /= hl;

    const nearHit = 1 - smooth(0.15, 1.6, dP);
    const inTank = 1 - smooth(0.22, 0.85, Math.abs(u - 0.44));
    const burst = (0.55 + 0.65 * nearHit + 0.45 * inTank + groundSlam) * (0.45 + 0.95 * rnd());
    const dx = rx * 0.85 + hx * 0.4 + r() * 0.45;
    const dy = Math.max(0.06, ry * 0.35 + hy * 0.28 + 0.22 + 0.32 * rnd());
    const dz = rz * 0.85 + hz * 0.4 + r() * 0.45;
    const dl = Math.hypot(dx, dy, dz) || 1;

    const vx = (dx / dl) * burst + vx0 * 0.35;
    const vy = (dy / dl) * burst + airVy;
    const vz = (dz / dl) * burst + vz0 * (0.35 + 0.25 * rnd());
    const spin = (2.6 + 8.5 * rnd()) * (0.55 + 0.65 * Math.max(nearHit, inTank));
    const wx = r(), wy = r(), wz = r(), wl = Math.hypot(wx, wy, wz) || 1;
    addVelocity(s, m, [vx, vy, vz], [(wx / wl) * spin, (wy / wl) * spin, (wz / wl) * spin]);
    s.state[m] = FREE; s.awake[m] = 1;
    s.scorch[m] = Math.min(0.85, (0.32 * inTank + 0.55 * nearHit) * (0.55 + 0.65 * rnd()));
  }

  // if enough of the far end stayed clear, toss it as one tumbling section that
  // breaks into panels as soon as it strikes the ground (phase 2)
  if (hulkCandidates.length >= 4) {
    for (const m of hulkCandidates) { s.state[m] = GROUP; s.group.push(m); s.scorch[m] = 0.1 + 0.2 * rnd(); }
    buildGroupCenter(s);
    let ax = s.cc0[0] - px, ay = s.cc0[1] - py, az = s.cc0[2] - pz;
    const al = Math.hypot(ax, ay, az) || 1;
    ax /= al; ay /= al; az /= al;
    const heave = 0.45 + 0.35 * rnd() + groundSlam * 0.25;
    const vg = [ax * heave + r() * 0.55 + vx0 * 0.3, Math.min(0.85, Math.max(-0.2, ay * 0.35 + 0.2 + rnd() * 0.3 + airVy * 0.5)), az * heave + (r() < 0 ? -0.35 : 0.35) + vz0 * 0.4];
    const wg = [(rnd() < 0.5 ? -1 : 1) * (2.0 + 2.2 * rnd()), r() * 1.6, r() * 1.8];
    for (const m of s.group) for (let j = m * per; j < (m + 1) * per; j++) {
      const o = j * 3, qx = QG[o], qy = QG[o + 1], qz = QG[o + 2];
      PP[o] -= (vg[0] + wg[1] * qz - wg[2] * qy) * H;
      PP[o + 1] -= (vg[1] + wg[2] * qx - wg[0] * qz) * H;
      PP[o + 2] -= (vg[2] + wg[0] * qy - wg[1] * qx) * H;
    }
    s.phase = 2;
  } else {
    for (const m of hulkCandidates) {
      const sp = 0.9 + 1.1 * rnd(), spin = 2.5 + 5 * rnd();
      const dx = r(), dy = 0.4 + rnd() * 0.6, dz = r(), dl = Math.hypot(dx, dy, dz) || 1;
      const wx = r(), wy = r(), wz = r(), wl = Math.hypot(wx, wy, wz) || 1;
      addVelocity(s, m, [(dx / dl) * sp + vx0 * 0.4, (dy / dl) * sp + airVy, (dz / dl) * sp + vz0 * 0.5], [(wx / wl) * spin, (wy / wl) * spin, (wz / wl) * spin]);
      s.state[m] = FREE; s.awake[m] = 1; s.scorch[m] = 0.2 * rnd();
    }
  }

  writeTransforms(s);
  return s;
}

// advance by dt seconds
export function stepShatter(s, dt) {
  if (!s.active) return;
  s.acc += Math.min(dt, 0.05);
  while (s.acc >= H && s.active) { substep(s); s.acc -= H; }
  writeTransforms(s);
}

function substep(s) {
  s.age += H;
  const { P, PP, per, group } = s;
  if (s.phase === 1) {
    // gravity turning the toppling part about the hinge
    let lever = 0, arm = 0;
    for (const m of group) for (let j = m * per; j < (m + 1) * per; j++) {
      const dy = P[j * 3 + 1] - s.hinge[1], dz = P[j * 3 + 2] - s.hinge[2];
      lever += dz * s.hit.dir;
      arm += dy * dy + dz * dz;
    }
    s.w = Math.max(s.w + (GRAV * lever * H) / Math.max(arm, 1e-9), NUDGE); // it never hangs: the impact started it tipping
    s.theta += s.w * H;
    let held = s.theta < RELEASE;
    const phi = s.hit.dir * s.theta, cs = Math.cos(phi), sn = Math.sin(phi);
    for (const m of group) for (let j = m * per; j < (m + 1) * per; j++) {
      const o = j * 3, y0 = s.QG[o + 1] + s.cc0[1] - s.hinge[1], z0 = s.QG[o + 2] + s.cc0[2] - s.hinge[2];
      P[o + 1] = s.hinge[1] + y0 * cs - z0 * sn;
      P[o + 2] = s.hinge[2] + y0 * sn + z0 * cs;
      if (P[o + 1] < 0) held = false; // it has reached the ground: the joint gives way at once
    }
    if (held) poseGroup(s);
    else {
      // the joint lets go: the toppling part keeps the hinge's motion and falls freely
      s.phase = 2;
      const om = s.w * s.hit.dir;
      for (const m of group) for (let j = m * per; j < (m + 1) * per; j++) {
        const o = j * 3;
        PP[o] = P[o];
        PP[o + 1] = P[o + 1] + om * (P[o + 2] - s.hinge[2]) * H;
        PP[o + 2] = P[o + 2] - om * (P[o + 1] - s.hinge[1]) * H;
      }
    }
  } else if (s.phase === 2) {
    // falling freely as one piece until it strikes the ground
    if (fall(s, group)) breakUp(s);
    else fit(s, group, s.QG, s.gq, s.gpos, s.none);
  }
  // the members thrown loose at the impact go on falling all the while
  let live = s.phase !== 0;
  for (let m = 0; m < s.n; m++) {
    if (s.state[m] !== FREE || !s.awake[m]) continue;
    s.one[0] = m;
    const hit = fall(s, s.one), o3 = m * 3, o4 = m * 4;
    fit(s, s.one, s.Q, s.q.subarray(o4, o4 + 4), s.pos.subarray(o3, o3 + 3), s.D.subarray(o3, o3 + 3));
    if (s.zeroG) { if (s.age < 12) live = true; else s.awake[m] = 0; continue; }
    // at rest once it is on the ground and its rigid motion has all but stopped
    const still = hit && Math.hypot(s.pos[o3] - s.ppos[o3], s.pos[o3 + 1] - s.ppos[o3 + 1], s.pos[o3 + 2] - s.ppos[o3 + 2]) <= SLEEP * H && Math.hypot(s.q[o4] - s.pq[o4], s.q[o4 + 1] - s.pq[o4 + 1], s.q[o4 + 2] - s.pq[o4 + 2]) <= 0.5 * TURN * H;
    s.ppos.set(s.pos.subarray(o3, o3 + 3), o3);
    s.pq.set(s.q.subarray(o4, o4 + 4), o4);
    s.touch[m] = still ? s.touch[m] + H : 0;
    if (s.touch[m] < 0.3) live = true;
    else {
      s.awake[m] = 0;
      for (let j = m * per; j < (m + 1) * per; j++) for (let k = 0; k < 3; k++) PP[j * 3 + k] = P[j * 3 + k];
    }
  }
  s.active = live;
}

// move the points of the given members on under gravity and keep them off
// the ground (or damp them in the sea). Returns whether any of them touched.
function fall(s, ms) {
  const { P, PP, per, floor, water, zeroG } = s, g = GRAV * H * H;
  if (zeroG) {
    for (const m of ms) for (let j = m * per; j < (m + 1) * per; j++) {
      const o = j * 3, vx = (P[o] - PP[o]) * 0.999, vy = (P[o + 1] - PP[o + 1]) * 0.999, vz = (P[o + 2] - PP[o + 2]) * 0.999;
      PP[o] = P[o]; PP[o + 1] = P[o + 1]; PP[o + 2] = P[o + 2];
      P[o] += vx; P[o + 1] += vy; P[o + 2] += vz;
    }
    return false;
  }
  let hit = false;
  for (const m of ms) for (let j = m * per; j < (m + 1) * per; j++) {
    const o = j * 3;
    let vx = P[o] - PP[o], vy = P[o + 1] - PP[o + 1], vz = P[o + 2] - PP[o + 2];
    const sp = Math.hypot(vx, vy, vz);
    if (sp > VMAX * H) { const k = (VMAX * H) / sp; vx *= k; vy *= k; vz *= k; } // nothing flies off at a silly speed
    PP[o] = P[o]; PP[o + 1] = P[o + 1]; PP[o + 2] = P[o + 2];
    P[o] += vx; P[o + 2] += vz;
    if (water && water(P[o], P[o + 2])) {
      const y = P[o + 1] + vy - g;
      if (y >= 0.02) { P[o + 1] = y; continue; }
      // in the sea: heavy drag, no bounce, settling awash in the waves
      const fy = -0.035, yn = Math.max(fy, P[o + 1] + vy * 0.8 - g * 0.18);
      P[o + 1] = yn;
      PP[o] = P[o] - vx * 0.86;
      PP[o + 1] = yn <= fy ? fy : P[o + 1] - (yn - PP[o + 1]) * 0.8;
      PP[o + 2] = P[o + 2] - vz * 0.86;
      hit = true;
      continue;
    }
    const fy = floor ? floor(P[o], P[o + 2]) : 0;
    const y = P[o + 1] + vy - g;
    if (y >= fy) { P[o + 1] = y; continue; }
    // on the ground: a little bounce, less slide
    P[o + 1] = fy;
    PP[o] = P[o] - vx * (1 - SLIDE);
    PP[o + 1] = fy + (vy < -0.5 * H ? vy * BOUNCE : 0);
    PP[o + 2] = P[o + 2] - vz * (1 - SLIDE);
    hit = true;
  }
  // and what is on the ground settles
  if (hit) for (const m of ms) for (let j = m * per; j < (m + 1) * per; j++) for (let k = 0; k < 3; k++) PP[j * 3 + k] = P[j * 3 + k] - (P[j * 3 + k] - PP[j * 3 + k]) * (1 - SETTLE);
  return hit;
}

// pull the points of the given members back onto the rigid shape they came
// from: the rotation that fits where they are against where they started
// (shape matching), about their middle. The rotation goes into q, and out
// gets where the point d (at rest, from that middle) is now.
function fit(s, ms, Q, q, out, d) {
  const { P, per, floor, water, zeroG } = s;
  let cx = 0, cy = 0, cz = 0, count = 0;
  for (const m of ms) for (let j = m * per; j < (m + 1) * per; j++) { cx += P[j * 3]; cy += P[j * 3 + 1]; cz += P[j * 3 + 2]; count++; }
  cx /= count; cy /= count; cz /= count;
  A.fill(0);
  for (const m of ms) for (let j = m * per; j < (m + 1) * per; j++) {
    const o = j * 3, px = P[o] - cx, py = P[o + 1] - cy, pz = P[o + 2] - cz;
    for (let r = 0; r < 3; r++) { const pr = r === 0 ? px : r === 1 ? py : pz; for (let c = 0; c < 3; c++) A[r * 3 + c] += pr * Q[o + c]; }
  }
  extractRotation(A, q);
  const R = quatMat(q[0], q[1], q[2], q[3]);
  let lift = 0;
  for (const m of ms) for (let j = m * per; j < (m + 1) * per; j++) {
    const o = j * 3, qx = Q[o], qy = Q[o + 1], qz = Q[o + 2];
    P[o] = cx + R[0] * qx + R[1] * qy + R[2] * qz;
    P[o + 1] = cy + R[3] * qx + R[4] * qy + R[5] * qz;
    P[o + 2] = cz + R[6] * qx + R[7] * qy + R[8] * qz;
    if (!zeroG) {
      const fy = water && water(P[o], P[o + 2]) ? -0.035 : floor ? floor(P[o], P[o + 2]) : 0;
      if (fy - P[o + 1] > lift) lift = fy - P[o + 1];
    }
  }
  // what lies on the ground lies on it whole: no point pushed under by the fit
  if (lift > 0) {
    for (const m of ms) for (let j = m * per; j < (m + 1) * per; j++) P[j * 3 + 1] += lift;
    cy += lift;
  }
  out[0] = cx + R[0] * d[0] + R[1] * d[1] + R[2] * d[2];
  out[1] = cy + R[3] * d[0] + R[4] * d[1] + R[5] * d[2];
  out[2] = cz + R[6] * d[0] + R[7] * d[1] + R[8] * d[2];
}

// The rotation closest to the 3×3 map a (row-major: a[r][c] is the sum of
// p'_r q_c, the rest axis c against the current r), as a quaternion (x, y, z,
// w): the eigenvector of the largest eigenvalue of Horn's matrix (Davenport's
// q-method), which takes the sums the other way round: S_ij = sum q_i p'_j.
const N = new Float64Array(16), V = new Float64Array(16);
function extractRotation(a, q) {
  const [sxx, sxy, sxz, syx, syy, syz, szx, szy, szz] = [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
  N.set([sxx + syy + szz, syz - szy, szx - sxz, sxy - syx,
         syz - szy, sxx - syy - szz, sxy + syx, szx + sxz,
         szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy,
         sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz]);
  jacobi4(N, V);
  let best = 0;
  for (let k = 1; k < 4; k++) if (N[k * 5] > N[best * 5]) best = k;
  for (let k = 0; k < 4; k++) q[k] = V[((k + 1) % 4) * 4 + best];
}

// eigen-decomposition of the symmetric 4×4 matrix M (row-major) by the cyclic
// Jacobi method: the eigenvalues end up on the diagonal, the eigenvectors in
// the columns of V.
function jacobi4(M, V) {
  V.fill(0);
  for (let k = 0; k < 4; k++) V[k * 5] = 1;
  for (let sweep = 0; sweep < 16; sweep++) {
    let off = 0, scale = 0;
    for (let p = 0; p < 4; p++) { scale += Math.abs(M[p * 5]); for (let r = p + 1; r < 4; r++) off += M[p * 4 + r] ** 2; }
    if (off <= 1e-18 * (scale * scale + 1e-30)) break;
    for (let p = 0; p < 3; p++) for (let r = p + 1; r < 4; r++) {
      const mpq = M[p * 4 + r];
      if (Math.abs(mpq) <= 1e-10 * (scale + 1e-30)) continue;
      // the turn that zeroes M[p][r]
      const app = M[p * 5], aqq = M[r * 5];
      const th = (aqq - app) / (2 * mpq), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), sn = t * c;
      for (let k = 0; k < 4; k++) {
        if (k !== p && k !== r) {
          const kp = M[k * 4 + p], kr = M[k * 4 + r];
          M[k * 4 + p] = M[p * 4 + k] = c * kp - sn * kr;
          M[k * 4 + r] = M[r * 4 + k] = c * kr + sn * kp;
        }
        const vp = V[k * 4 + p], vr = V[k * 4 + r];
        V[k * 4 + p] = c * vp - sn * vr;
        V[k * 4 + r] = c * vr + sn * vp;
      }
      M[p * 5] = c * c * app - 2 * sn * c * mpq + sn * sn * aqq;
      M[r * 5] = sn * sn * app + 2 * sn * c * mpq + c * c * aqq;
      M[p * 4 + r] = M[r * 4 + p] = 0;
    }
  }
}

// the toppling part while the hinge holds: tipped by theta about the hinge
function poseGroup(s) {
  const phi = s.hit.dir * s.theta, cs = Math.cos(phi), sn = Math.sin(phi);
  s.gq[0] = Math.sin(phi / 2); s.gq[1] = 0; s.gq[2] = 0; s.gq[3] = Math.cos(phi / 2);
  const dy = s.cc0[1] - s.hinge[1], dz = s.cc0[2] - s.hinge[2];
  s.gpos[0] = s.cc0[0];
  s.gpos[1] = s.hinge[1] + dy * cs - dz * sn;
  s.gpos[2] = s.hinge[2] + dy * sn + dz * cs;
}

// the toppling part has struck the ground: its joints give, and each member
// goes its own way, thrown hardest where the structure came down fastest
function breakUp(s) {
  const { P, PP, per, C0, cc0, gpos } = s, rnd = s.rnd, r = () => rnd() - 0.5;
  const R = quatMat(s.gq[0], s.gq[1], s.gq[2], s.gq[3]);
  for (const m of s.group) {
    s.state[m] = FREE; s.awake[m] = 1; s.touch[m] = 0;
    // it goes on from where the toppling part had got it to
    const o = m * 3, ox = C0[o] - cc0[0], oy = C0[o + 1] - cc0[1], oz = C0[o + 2] - cc0[2];
    s.pos[o] = s.ppos[o] = gpos[0] + R[0] * ox + R[1] * oy + R[2] * oz;
    s.pos[o + 1] = s.ppos[o + 1] = gpos[1] + R[3] * ox + R[4] * oy + R[5] * oz;
    s.pos[o + 2] = s.ppos[o + 2] = gpos[2] + R[6] * ox + R[7] * oy + R[8] * oz;
    s.q.set(s.gq, m * 4);
    s.pq.set(s.gq, m * 4);
    let speed = 0;
    for (let j = m * per; j < (m + 1) * per; j++) speed = Math.max(speed, Math.hypot(P[j * 3] - PP[j * 3], P[j * 3 + 1] - PP[j * 3 + 1], P[j * 3 + 2] - PP[j * 3 + 2]));
    const k = Math.min(1.4, 0.35 + speed * 0.3 / H), shock = s.hit.shock ?? 1, sp = (0.5 + 0.8 * rnd()) * k * shock, spin = (2 + 5 * rnd()) * Math.min(1, k) * shock;
    const dx = r(), dy = 0.4 + r() * 0.6, dz = r(), l = Math.hypot(dx, dy, dz) || 1; // any way, but up more often than not
    let wx = r(), wy = r(), wz = r();
    const wl = Math.hypot(wx, wy, wz) || 1;
    addVelocity(s, m, [(dx / l) * sp, (dy / l) * sp + 0.1, (dz / l) * sp], [(wx / wl) * spin, (wy / wl) * spin, (wz / wl) * spin]);
  }
  s.group = [];
  s.phase = 0;
}

// add a velocity (scene units/s) and a spin (rad/s) to whatever the points
// of member m already have
function addVelocity(s, m, v, w) {
  const { PP, Q, per } = s;
  for (let j = m * per; j < (m + 1) * per; j++) {
    const o = j * 3, qx = Q[o], qy = Q[o + 1], qz = Q[o + 2];
    PP[o] -= (v[0] + w[1] * qz - w[2] * qy) * H;
    PP[o + 1] -= (v[1] + w[2] * qx - w[0] * qz) * H;
    PP[o + 2] -= (v[2] + w[0] * qy - w[1] * qx) * H;
  }
}

// row-major rotation matrix of the quaternion (x, y, z, w), in RM
function quatMat(x, y, z, w) {
  const xx = x * x, xy = x * y, xz = x * z, yy = y * y, yz = y * z, zz = z * z, wx = w * x, wy = w * y, wz = w * z;
  RM[0] = 1 - 2 * (yy + zz); RM[1] = 2 * (xy - wz); RM[2] = 2 * (xz + wy);
  RM[3] = 2 * (xy + wz); RM[4] = 1 - 2 * (xx + zz); RM[5] = 2 * (yz - wx);
  RM[6] = 2 * (xz - wy); RM[7] = 2 * (yz + wx); RM[8] = 1 - 2 * (xx + yy);
  return RM;
}

// each member's rigid transform in world space, 7 floats per member: where
// its rest centre is now (xyz) and its rotation (xyzw)
export const shatterTransforms = (s) => s.x;
function writeTransforms(s) {
  const { x, C0, state, pos, q, n } = s;
  if (s.phase === 1) poseGroup(s);
  const R = quatMat(s.gq[0], s.gq[1], s.gq[2], s.gq[3]);
  for (let m = 0; m < n; m++) {
    const o = m * 7;
    if (state[m] === GROUP) {
      const dx = C0[m * 3] - s.cc0[0], dy = C0[m * 3 + 1] - s.cc0[1], dz = C0[m * 3 + 2] - s.cc0[2];
      x[o] = s.gpos[0] + R[0] * dx + R[1] * dy + R[2] * dz;
      x[o + 1] = s.gpos[1] + R[3] * dx + R[4] * dy + R[5] * dz;
      x[o + 2] = s.gpos[2] + R[6] * dx + R[7] * dy + R[8] * dz;
      for (let k = 0; k < 4; k++) x[o + 3 + k] = s.gq[k];
    } else if (state[m] === FREE) {
      for (let k = 0; k < 3; k++) x[o + k] = pos[m * 3 + k];
      for (let k = 0; k < 4; k++) x[o + 3 + k] = q[m * 4 + k];
    } else {
      for (let k = 0; k < 3; k++) x[o + k] = C0[m * 3 + k];
      x[o + 3] = 0; x[o + 4] = 0; x[o + 5] = 0; x[o + 6] = 1;
    }
  }
}
