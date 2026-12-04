# Starship: Pixel Flight

Fly Starship yourself, in a browser: steer with the arrow keys or a slide and hold one button to burn. Everything is real 3D, drawn as crisp pixel art: Gaussian splats with a small palette and dark outlines.

![The full rocket lifting off at night](docs/screenshots/liftoff.png)

## Play

**Online:** https://jeffreyyao.github.io/starship-pixel-flight/

Or run it locally:

```bash
npm install
npm run dev
```

Open the address Vite prints. Requires Node 20.19+ (22.12+ on the 22 line) and a browser with WebGL 2.

`npm run build` writes a static site to `dist/` that any web host can serve.

## Screenshots

| | |
|---|---|
| ![The booster turns away from Starship above the planet](docs/screenshots/staging.png)<br>Booster and Starship part ways | ![The booster coming down beside the launch tower, engines lit](docs/screenshots/booster-landing.png)<br>Bring the booster down to the tower arms |
| ![The whole planet seen from orbit](docs/screenshots/orbit.png)<br>Once around the planet | ![Starship glowing pink during reentry](docs/screenshots/reentry.png)<br>The heat shield glows on the way home |
| ![Starship tilting upright over the coast with its engines lit](docs/screenshots/flip.png)<br>Flip upright and burn | ![Starship held by the tower arms at night](docs/screenshots/catch.png)<br>Starship caught by the tower |
| ![Starship lifting off in a cloud of fire and dust](docs/screenshots/hop.png)<br>Lift off for the pad to pad hop | ![A fireball as the launch tower breaks apart](docs/screenshots/tower-hit.png)<br>Hit the tower and it comes apart |

## Missions

- **Return from space**: belly-flop down from 2.4 km, glide in, light the engines, flip upright and lower the ship's catch pins onto the tower's chopstick arms. The arms close by themselves once you hover into the window below them.
- **Pad to pad hop**: lift off from pad A, climb over the high bay, cross 275 m and land on the legs on pad B.
- **Orbital flight**: launch the full stack (Super Heavy and Starship), bring the booster home, go once around the planet, and land Starship.
  1. The computer launches at full throttle and tilts the nose over by itself, all the way to orbit.
  2. When the booster drops off, the camera follows it as it turns round. You take over 2.3 km above the launch site: brake, line up and come down between the tower's arms. Caught or lost, the flight goes on, but a catch adds its score to your total.
  3. The camera returns to Starship, which kept climbing meanwhile. The computer finishes the climb, goes once round, brakes out of orbit and reenters belly first.
  4. Below 2.4 km you take over again for the same belly-flop, flip and catch as the first mission. A tower the booster broke is rebuilt by then.

  Fuel is never topped up. The booster and Starship each save part of their tank on the way up, and each landing starts with exactly what is left.

  The planet is scaled down (600 km radius) so an orbit takes about half an hour of game time, and time warp runs automatically on the quiet stretches.

**If you crash into a facility, it breaks the way it is built.** Every structure is made of members, and the ship breaks their joints, not the members. The tower is a steel truss, so the bars around the impact are thrown off whole while the lattice above stays joined, tips over about its far face and only comes apart into bars when it slams into the ground. The launch mount breaks into its ring arcs and legs, the chopsticks into beam sections, the high bay topples as a block and breaks into wall panels and roof slabs, and a pad cracks into wedges. Loose pieces tumble, bounce and roll to a stop.

**Cadet** gives more fuel, calm air and softer touchdown limits. **Pilot** has tight fuel, gusty wind and real limits, and scores ×1.5. Your best score for each mission is kept in the browser.

## Controls

There are only two of them.

- **Steer left or right.** Use ← →, or press anywhere and slide sideways: a small stick appears there, and sliding further steers harder. Right turns the nose clockwise, the way it looks on screen. Let go and the turn stops and the ship holds its tilt: straightening up is your job.
- **Hold to burn.** Hold the button and the engines light at 40% and open up to full in about a second. Let go and they throttle back to off a little faster than they opened: about a second from full. Hold longer for more thrust; tap for a nudge. Hovering (about 50%) is a rhythm of holding and letting go, and short taps get you below the 40% minimum a Raptor can hold.

| Key | |
|---|---|
| press and slide | steer (the right mouse button also burns) |
| space | hold to burn |
| ← / → | steer |
| W / S | swing the view up over the ship or down beneath it |
| A / D | swing the view round to either side of the ship (up to 70°) |
| F | time warp while gliding, or faster warp in orbit |
| C | camera distance: follow, wide, close (in space: follow, wide, map); also recentres the view |
| T | day or night (also on the menu; remembered) |
| - / = | chunkier / finer pixels |
| P · R · esc | pause · restart · menu |
| 1 · 2 · 3 · D · ⏎ | in the menu: pick a mission, toggle difficulty, launch |

**On a phone or tablet** the left thumb holds a round **THRUST** button in the bottom left corner, whose orange fill rises with the throttle; ⏩ WARP sits just above it while it can be used. The right thumb slides anywhere on the play field to steer (a **⟷ SLIDE TO STEER** label lights up while you do), and pause · camera · day/night · restart · menu run along the bottom right, in that thumb's corner. Both thumbs work at once. Landscape gives the widest view. Add `?touch=1` to the address to show the controls on a desktop.

The flight is planar, so the ship always turns the way you steer it. The side radar (bottom left) shows where you'll end up if nothing changes, and the green beam marks the target. While the computer flies the orbital flight, the radar becomes an orbit map, and the telemetry shows apoapsis, periapsis, the pitch, both stages' fuel, the predicted landing error and the heat shield.

## How it's built

```
src/
  main.js        renderer, effects (plume, plasma, steam, explosions), camera, game loop
  physics.js     flight model, missions, difficulty, collisions, scoring (no three.js)
  orbit.js       the orbital flight: launch, staging, orbit, deorbit, reentry, hand-off
  shatter.js     facilities breaking into their members on a crash: rigid bodies, no three.js
  ui.js          menu, telemetry, side radar, hints, result card
  touch.js       on-screen controls for phones and tablets: the thrust button, warp, the menu row
  model.js       Starship, Super Heavy, the tower and arms, pads, high bay, ground, as SDF shapes
  earth.js       the planet from orbit: surface, clouds and atmosphere
  flight.js      the scripted catch that plays behind the menu
  engine/
    sdf.js         signed-distance shapes and the surface sampler
    post.js        the pixel pass: low-res render, palette by vote, outlines
    noise.js       hashes and value noise
    screen.js      full-window canvas, loading text, pixel size
tools/
  tune.mjs       flies the catch, the hop and the booster's return with an autopilot
  tune-orbit.mjs checks the computer's orbital flight up to the hand-off
  tune-shatter.mjs flies into each facility and reports how it breaks
```

- **Models are built in the browser.** Each part is a set of signed-distance shapes. The sampler turns its surface into flat splats ("surfels") a couple of centimetres apart, and each moving part (ship, four flaps, legs, both arms) sits in its own three.js group.
- **Lighting is live.** A [Spark](https://github.com/sparkjsdev/spark) modifier lights every splat each frame from its normal: moonlight, the tower floodlights, and the engines or a fireball as a moving point light. The plume, plasma, steam, explosions and target beams are splats moved on the GPU.
- **Day and night.** Every colour ramp has a night and a day version, and the shaders pick one with a single value, so switching is instant. The pixel pass swaps the palette and draws the sky as a dithered gradient worked out from each pixel's view direction. It costs nothing and doesn't get in the way of the outlines. `?time=day` forces daytime.
- **Ground and sea.** Wind-rippled dunes with scrub, kept flat along the flight line and under buildings. A wet-sand band with water running up the beach. The sea grades from shallows to deep water, with breakers, a surf line and a glitter path towards the moon or sun.
- **Space.** Above 6 km the view switches to the planet, drawn as splats lit by the sun: oceans with a glint, land, deserts, ice, city lights on the night side and a warm band at sunset, under a cloud shell and an atmosphere glow at the limb. The ship is drawn far larger than the planet's scale, as space games usually do.
- **Breaking up.** Each facility is sampled into surfels that know their member: a column section, a lattice bar, a mount leg, a wall panel. On a crash the CPU simulates the members as rigid bodies (`src/shatter.js`): the joints near the impact give way and throw their bars clear, whatever stands above tips over as one piece until the crushed joint lets go, then falls and breaks apart on landing. A loose member is a handful of points on its surface, moved as particles and pulled back onto its best-fitting rigid shape each step, so bars tumble and come to rest on the ground. Each frame the members' positions and rotations go to the GPU in a small table and a shader poses every surfel by its member.
- **The pixel pass** draws the splats as hard discs at twice the art resolution. Each 2×2 block becomes one pixel, which takes the palette colour most of its samples chose, and silhouette pixels get a darker outline.
- **The physics is planar and pure.** It covers gravity, drag across and along the hull (a belly-flop falls at about 85 m/s and tilting it glides), thrust up to 2 g (hover at about 50%), a 40% minimum throttle, wind gusts and fuel. Steering sets a turning rate (50°/s with the engines lit, 30°/s without), and letting go stops the turn. The one thrust button ramps the throttle up at 0.7 per second and back down at 0.8.

### Tuning the difficulty

```bash
npm run tune
```

Flies each mission and difficulty with an autopilot that has only what a player has: a stick that steers, and the one thrust button, which it taps on and off around the throttle it wants, no faster than a person can. It flies perfectly, with 0.25 s reactions, and with a careful final approach. Every run should succeed on Cadet and on Pilot; Pilot on tight fuel. Mission and difficulty numbers live at the top of `src/physics.js`.

```bash
node tools/tune.mjs --handoff
```

Flies the catch from each hand-off the orbital mission can produce, from one edge of the landing-error window to the other, fast and carefully. Most should be caught: the careful approach from anywhere but the edges of the window, the fast approach from nearer the middle.

```bash
node tools/tune-orbit.mjs
```

Flies the computer's whole orbital flight at several frame rates, with and without the time warp, checks the throttle stays at 100% on the way up, reports how close to Starbase each run hands over, and then flies the catch from there. The numbers are at the top of `src/orbit.js`.

```bash
node tools/tune-shatter.mjs
```

Flies into the tower from both sides and at three heights, onto the launch mount, into the chopsticks, the high bay and a pad, and reports what gives way at each impact, when the toppling part lets go and lands, when everything has come to rest and how far the pieces travelled. Every run should end at rest. The hits' parameters are the `SHATTER` table in `src/main.js`.

## Credits

- The pixel-art splat renderer (SDF sampler, pixel pass, noise) comes from [pixelart-gaussiansplat](https://github.com/cobanov/pixelart-gaussiansplat) by Mert Cobanov, MIT licensed.
- [Spark](https://github.com/sparkjsdev/spark) by World Labs renders the splats; [three.js](https://threejs.org) does the rest.
- A fan project, not affiliated with SpaceX.

## License

MIT, see [LICENSE](LICENSE).
