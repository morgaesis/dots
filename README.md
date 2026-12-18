# Dancing Dots

Each dot moves toward a friend and away from an enemy. Change how the dots
choose their partners and the swarm can form rings, split into groups or
scatter.

[Open the 3D simulation](https://dots.morgaes.is/?p=depth) and drag to orbit
the swarm. Press **Space** to pause or resume. Choose **4D** and hold **Shift**
while dragging to rotate through the fourth dimension.

## Explore the swarm

- **Tesseract** traces the 32 edges of a four-dimensional cube. Pulses move
  along the edges while the camera stays still. Use a browser with WebGL2.
- **Spin** turns around the vertical axis. Drag to stop it, choose **Top**
  for an overhead view or **Reset** to face forward.
- **Track** lets you choose Organ or Prism. Auto plays Prism in 4D and Organ
  in 2D and 3D. Use **Music** if the browser blocks autoplay.
- **Custom** includes the Ecology switch.

Controls hide after ten seconds of inactivity. Move the pointer, tap the
canvas or press a key to bring them back.

## Run locally

Use Node.js 22.18 or later and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Append `?p=depth` for the 3D preset.
The address bar tracks the simulation settings, so you can copy the URL to
share a scenario.

## Test and build

`npm test` checks the controls, relationship formulas and pointer navigation.
`npm run build` type-checks the app and writes the static site to `dist/`.
Use `npm run preview` to serve that build locally.
