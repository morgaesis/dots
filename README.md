# Dancing Dots

Each dot moves toward a friend and away from an enemy. Change how the dots
choose their partners and the swarm can form rings, split into groups or
scatter.

[Open the 3D simulation](https://dots.morgaes.is/?p=depth) and drag to orbit
the swarm. Press **Space** to pause or resume. Choose **4D** and hold **Shift**
while dragging to rotate through the fourth dimension.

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
