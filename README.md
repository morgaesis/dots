# Dancing Dots

In the [original 2D simulation](https://dots.morgaes.is/?p=o&s=2&pal=i),
each of 1,000 dots moves toward a friend and
away from an enemy. Watch the dots gather into knots, pull apart and regroup.

[![A thousand blue dots gather into spirals and scatter across a dark canvas.](public/media/swarm-2d.gif)](https://dots.morgaes.is/watch.html)

[Watch 30 seconds with sound](https://dots.morgaes.is/watch.html) ·
[MP4](https://dots.morgaes.is/media/dots.mp4) ·
[WebM](https://dots.morgaes.is/media/dots.webm)

## Things to try

- **Zoom in or out.** Scroll over the [dots](https://dots.morgaes.is/?p=o) or press **+** or **-**.
  Each preset starts at a fixed zoom level.
  Press **0** to reset the view.
- **Part the swarm.** Hold Ctrl and click or drag to push dots away.
  Press Space to freeze the pattern or resume motion.
- **[Explore in 3D](https://dots.morgaes.is/?p=depth).** Drag to orbit the swarm. Open **Controls** and
  choose **Top** for a bird’s-eye view, **Spin** for a slow turn around the
  vertical axis or **Reset** to face the front.
- **Try the [4D swarm](https://dots.morgaes.is/?p=hyper).** Shift-drag to rotate
  through the fourth dimension. Watch the dots change colour as they move
  along the fourth axis.
- **Add a soundtrack.** Under **Controls** → **Music & volume**, turn on
  **Music**. **Auto** pairs the 4D swarm with **Prism** and the other views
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

Open the local URL Vite prints. Add `?p=depth` to start in 3D.

- `npm test` checks the controls, geometry, pointer navigation and formula parser.
- `npm run build` type-checks the app and writes the static site to `dist/`.
- `npm run preview` serves that build locally.
