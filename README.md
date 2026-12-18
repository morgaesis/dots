# Dancing Dots

In the [original simulation](https://dots.morgaes.is/?p=o), each of 1,000 dots moves toward a friend and
away from an enemy. Watch the dots gather into knots, pull apart and regroup.
Then [try a 3D variation](https://dots.morgaes.is/?p=depth) with 80,000 dots.

[![A blue swarm of dots twists into clusters in 3D.](public/media/preview.gif)](https://dots.morgaes.is/watch.html)

[Watch 30 seconds with sound](https://dots.morgaes.is/watch.html) ·
[MP4](https://dots.morgaes.is/media/dots.mp4) ·
[WebM](https://dots.morgaes.is/media/dots.webm)

## Things to try

- **Part the swarm.** Hold Ctrl and click among the dots to push them away.
  Press Space to freeze the pattern or resume motion.
- **Explore the swarm.** Drag to orbit in 3D or 4D. Open **Controls** and
  choose **Top** for a bird’s-eye view, **Spin** for a slow turn around the
  vertical axis or **Reset** to face the front.
- **Follow the blue cube.** A [tesseract](https://dots.morgaes.is/?p=tesseract)
  is a four-dimensional cube. In the 3D projection, the blue cube appears
  to pass through the orange one. The eight edges between them stay connected.
  Shift-drag to turn it through the fourth dimension yourself.
- **Add a soundtrack.** Under **Controls** → **Music & volume**, turn on
  **Music**. **Auto** pairs the 4D views with **Prism** and the other views
  with **Organ**. Pick a track to keep it playing across modes.
- **Grow a colony.** Turn on **Ecology** under **Controls** → **Rules & ecology** to watch
  colonies feed, grow and burst into individual dots.

The controls fade after ten seconds. Move the pointer or tap to bring them
back.

**Recording tip.** Add `&hud=0` to a preset URL, as in
[3D without controls](https://dots.morgaes.is/?p=depth&hud=0). Click the
canvas or press Escape to restore the controls.

## Run locally

Use Node.js 22.18 or later, npm and a browser with WebGL2.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. Add `?p=tesseract` to start with the hypercube.

- `npm test` checks the controls, geometry, pointer navigation and formula parser.
- `npm run build` type-checks the app and writes the static site to `dist/`.
- `npm run preview` serves that build locally.
