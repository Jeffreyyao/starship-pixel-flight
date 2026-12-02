# Starship: Pixel Flight

Fly Starship yourself, in a browser: drag the ship to tilt it and hold one button to burn. Everything is real 3D, drawn as crisp pixel art: Gaussian splats with a small palette and dark outlines.

## Play

**Online:** https://jeffreyyao.github.io/starship-pixel-flight/

Or run it locally:

```bash
npm install
npm run dev
```

Open the address Vite prints. Requires Node 20.19+ (22.12+ on the 22 line) and a browser with WebGL 2.

`npm run build` writes a static site to `dist/` that any web host can serve.

## Missions

- **Return from space**: belly-flop down from 2.4 km, glide in, light the engines, flip upright and lower the ship's catch pins onto the tower's chopstick arms. The arms close by themselves once you hover into the window below them.
- **Pad to pad hop**: lift off from pad A, climb over the high bay, cross 275 m and land on the legs on pad B.
- **Orbital flight**: launch the full stack (Super Heavy and Starship) from the launch mount, go once around the planet, and come home to the tower beside the pad.
  1. Climb dead straight until you clear the tower.
  2. Follow the guide pitch through the gravity turn. The booster drops off by itself when it runs dry.
  3. Burn until apoapsis reaches about 90 km, coast to the top, then burn level until periapsis passes 80 km.
  4. About three quarters of the way round, turn retrograde and burn at minimum throttle until the predicted landing error reads about 0 km.
  5. Reenter with the black heat shield (belly) facing the airflow. Changing the angle of attack stretches or shortens the glide.
  6. Below 2.4 km you're over Starbase for the same belly-flop, flip and catch as the first mission, plus an orbit bonus. The ship arrives at the first mission's entry speed, slid along its line by your landing error: how far off you come down sets how far from the tower the catch starts.

  The planet is scaled down (600 km radius) so an orbit takes about half an hour of game time, and time warp runs automatically on the quiet stretches.

**If you crash into a facility, it breaks the way it is built.** Every structure is made of members, and the ship breaks their joints, not the members. The tower is a steel truss, so the bars around the impact are thrown off whole while the lattice above stays joined, tips over about its far face and only comes apart into bars when it slams into the ground. The launch mount breaks into its ring arcs and legs, the chopsticks into beam sections, the high bay topples as a block and breaks into wall panels and roof slabs, and a pad cracks into wedges. Loose pieces tumble, bounce and roll to a stop.

**Cadet** gives more fuel, calm air and softer touchdown limits. **Pilot** has tight fuel, gusty wind and real limits, and scores ×1.5. Your best score for each mission is kept in the browser.

## Controls

There are only two of them.

- **Drag the ship to tilt it.** Press on the ship (or anywhere on the play field: the ship is a small, moving target for a thumb) and drag sideways. Dragging right turns the nose clockwise, the way it looks on screen; dragging left turns it the other way. Let go and the ship holds its tilt. It turns to the tilt you asked for at its own rate (faster with the engines lit), and a dashed guide shows where the nose is heading meanwhile. A drag of about 400 px is a quarter turn on a desktop window, 200 px on a phone.
- **Hold to burn.** Hold the button and the engines light at 40% and open up to full in about a second. Let go and they throttle back to off a little faster than they opened: about a second from full. Hold longer for more thrust; tap for a nudge. Hovering (about 50%) is a rhythm of holding and letting go, and short taps get you below the 40% minimum a Raptor can hold.

| Key | |
|---|---|
| drag | tilt the ship (the right mouse button also burns) |
| space or ↑ | hold to burn |
| ← / → | walk the tilt, for keyboard players |
| F | time warp while gliding, or faster warp in orbit |
| C | camera distance: follow, wide, close (in space: follow, wide, map) |
| T | day or night (also on the menu; remembered) |
| - / = | chunkier / finer pixels |
| P · R · esc | pause · restart · menu |
| 1 · 2 · 3 · D · ⏎ | in the menu: pick a mission, toggle difficulty, launch |

**On a phone or tablet** the left thumb holds a round **THRUST** button in the bottom left corner, whose orange fill rises with the throttle; ⏩ WARP sits just above it while it can be used. The right thumb drags anywhere on the play field to tilt the ship (a **⟷ DRAG TO TILT** label lights up while you do), and pause · camera · day/night · restart · menu run along the bottom right, in that thumb's corner. Both thumbs work at once. Landscape gives the widest view. Add `?touch=1` to the address to show the controls on a desktop.

The flight is planar, so the ship always turns the way you drag it. The side radar (bottom left) shows where you'll end up if nothing changes, and the green beam marks the target. In the orbital flight the radar becomes an orbit map, and the telemetry shows apoapsis, periapsis, the guide pitch, both stages' fuel, the predicted landing error and the heat shield.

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
  tune.mjs       flies the catch and the hop with a keyboard-only autopilot
  tune-orbit.mjs flies the orbital flight up to the hand-off
  tune-shatter.mjs flies into each facility and reports how it breaks
```

- **Models are built in the browser.** Each part is a set of signed-distance shapes. The sampler turns its surface into flat splats ("surfels") a couple of centimetres apart, and each moving part (ship, four flaps, legs, both arms) sits in its own three.js group.
- **Lighting is live.** A [Spark](https://github.com/sparkjsdev/spark) modifier lights every splat each frame from its normal: moonlight, the tower floodlights, and the engines or a fireball as a moving point light. The plume, plasma, steam, explosions and target beams are splats moved on the GPU.
- **Day and night.** Every colour ramp has a night and a day version, and the shaders pick one with a single value, so switching is instant. The pixel pass swaps the palette and draws the sky as a dithered gradient worked out from each pixel's view direction. It costs nothing and doesn't get in the way of the outlines. `?time=day` forces daytime.
- **Ground and sea.** Wind-rippled dunes with scrub, kept flat along the flight line and under buildings. A wet-sand band with water running up the beach. The sea grades from shallows to deep water, with breakers, a surf line and a glitter path towards the moon or sun.
- **Space.** Above 6 km the view switches to the planet, drawn as splats lit by the sun: oceans with a glint, land, deserts, ice, city lights on the night side and a warm band at sunset, under a cloud shell and an atmosphere glow at the limb. The ship is drawn far larger than the planet's scale, as space games usually do.
- **Breaking up.** Each facility is sampled into surfels that know their member: a column section, a lattice bar, a mount leg, a wall panel. On a crash the CPU simulates the members as rigid bodies (`src/shatter.js`): the joints near the impact give way and throw their bars clear, whatever stands above tips over as one piece until the crushed joint lets go, then falls and breaks apart on landing. A loose member is a handful of points on its surface, moved as particles and pulled back onto its best-fitting rigid shape each step, so bars tumble and come to rest on the ground. Each frame the members' positions and rotations go to the GPU in a small table and a shader poses every surfel by its member.
- **The pixel pass** draws the splats as hard discs at twice the art resolution. Each 2×2 block becomes one pixel, which takes the palette colour most of its samples chose, and silhouette pixels get a darker outline.
- **The physics is planar and pure.** It covers gravity, drag across and along the hull (a belly-flop falls at about 85 m/s and tilting it glides), thrust up to 2 g (hover at about 50%), a 40% minimum throttle, wind gusts and fuel. The tilt you ask for by dragging is a commanded attitude: the ship turns towards it at its rate limit (50°/s with the engines lit, 30°/s without) and stops on it without overshoot. The one thrust button ramps the throttle up at 0.7 per second and back down at 0.8.

### Tuning the difficulty

```bash
npm run tune
```

Flies each mission and difficulty with an autopilot that has only what a player has: a drag that sets the tilt, and the one thrust button, which it taps on and off around the throttle it wants, no faster than a person can. It flies perfectly, with 0.25 s reactions, and with a careful final approach. Every run should succeed on Cadet and on Pilot; Pilot on tight fuel. Mission and difficulty numbers live at the top of `src/physics.js`.

```bash
node tools/tune.mjs --handoff
```

Flies the catch from each hand-off the orbital mission can produce, from one edge of the landing-error window to the other, fast and carefully. Most should be caught: the careful approach from anywhere but the edges of the window, the fast approach from nearer the middle.

```bash
node tools/tune-orbit.mjs
```

Does the same for the orbital flight, cleanly and sloppily (0.3 s reactions and a wobbly gravity turn), reports how close to Starbase each run hands over, and then flies the catch from there. `--sweep` deorbits at every angle from 180° to 320°. The numbers are at the top of `src/orbit.js`.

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
