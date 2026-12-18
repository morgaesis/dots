# Dancing Dots

In the original simulation, each of 1,000 dots moves toward a friend and
away from an enemy. Watch the dots gather into knots, pull apart and regroup.
Then [try a 3D variation](https://dots.morgaes.is/?p=depth) with 80,000 dots.

[![A tesseract drawn in blue and orange dots against a dark background.](public/media/tesseract.jpg)](https://dots.morgaes.is/media/dots.mp4)

[Watch the 30-second preview with sound](https://dots.morgaes.is/media/dots.mp4)

## Things to try

- **Change your viewpoint.** Drag to orbit the swarm. **Spin** turns the camera
  around the vertical axis until you drag or stop it. **Top** looks straight
  down. **Reset** returns to the front.
- **Explore a fourth dimension.** Choose **Tesseract** and follow the pulses
  along its 32 edges. Hold `Shift` while dragging to rotate through the fourth
  dimension.
- **Listen to the swarm.** Turn on **Music**. The **Auto** setting pairs 4D
  with Prism, a pattern of bells over a bass line. Other modes use Organ.
  Choose either score under **Track** to keep it as you switch modes.
- **Grow a colony.** Open **Custom** and turn on **Ecology**. Watch colonies
  feed, grow and burst back into individual dots.

Press `Space` to pause or resume. The controls fade after ten seconds of
inactivity. Move the pointer, tap the canvas or press a key to bring them back.

To record without controls, append `&hud=0` to a preset URL. For example,
[open the 3D swarm without controls](https://dots.morgaes.is/?p=depth&hud=0).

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
