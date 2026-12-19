import assert from "node:assert/strict";
import test from "node:test";
import { compileIndexFormula, validateIndexFormula } from "../app/RelationshipRules.ts";
import { isPointerHeadingToRect } from "../app/PointerIntent.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("renders the simulation controls and presets", async (t) => {
  const server = await createServer({
    server: { middlewareMode: true, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { DotSimulation } = await server.ssrLoadModule("/app/DotSimulation.tsx");
  const html = renderToStaticMarkup(createElement(DotSimulation));
  assert.match(html, /Detecting GPU/);
  assert.match(html, /Original/);
  assert.match(html, /Rings/);
  assert.match(html, /Flies/);
  assert.match(html, /Cliques/);
  assert.match(html, /Prebuilts/);
  assert.match(html, /Orbitals/);
  assert.match(html, /Fireflies/);
  assert.match(html, /Archipelago/);
  assert.match(html, /Mirror Dance/);
  assert.match(html, /Sevenfold/);
  assert.match(html, /Crossfire/);
  assert.match(html, /Outbreak/);
  assert.match(html, /Filaments/);
  assert.match(html, /Tribes/);
  assert.match(html, /Static/);
  assert.match(html, /Tidepool/);
  assert.match(html, /Counterpoint/);
  assert.match(html, />3D</);
  assert.match(html, />4D</);
  assert.match(html, /Rules &amp; ecology/);
  assert.doesNotMatch(html, /Tesseract/);
  assert.match(html, /Auto · Organ/);
  assert.match(html, />Prism</);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-label="Named prebuilt simulations"/);
  assert.equal((html.match(/role="menuitem"/g) ?? []).length, 15);
  assert.match(html, /aria-controls="custom-rules-panel"/);
  assert.match(html, /Canvas tools/);
  assert.match(html, /New dance/);
  assert.match(html, /Controls/);
  assert.match(html, /Full screen/);
  assert.match(html, /Music/);
  assert.match(html, /id="music-volume"/);
  assert.match(html, /aria-label="Simulation controls"/);
  assert.match(html, /measuring · 2D/);
  assert.match(html, /Show performance details/);
  assert.match(html, /Ctrl/);
  assert.match(html, />Space</);
  assert.match(html, />About</);
  assert.match(html, /aria-controls="about-panel"/);
  assert.doesNotMatch(html, /id="about-panel"/);
});

test("parses relationship formulas without executing JavaScript", () => {
  const offsetCycle = compileIndexFormula("(i * 7 + 3) % n");
  const backwards = compileIndexFormula("i - 5");

  assert.equal(offsetCycle(4, 100, 9), 31);
  assert.equal(backwards(2, 100, 9), 97);
  assert.equal(compileIndexFormula("r")(4, 100, 71), 71);
  assert.equal(compileIndexFormula("1 / (i - 4)")(4, 100, 71), 0);
  assert.doesNotThrow(() => validateIndexFormula("(i + n / 2) % n"));
  assert.throws(() => validateIndexFormula("globalThis.alert(1)"), /Unsupported character/);
  assert.throws(() => validateIndexFormula("i / 0"), /finite number/);
  assert.throws(() => validateIndexFormula("(i + 1"), /parenthesis/);
});

test("preserves a diagonal pointer path from the prebuilt trigger into its menu", () => {
  const origin = { x: 880, y: 59 };
  const menu = { top: 75, right: 983, bottom: 595, left: 503 };

  assert.equal(isPointerHeadingToRect(origin, { x: 854, y: 64 }, menu), true);
  assert.equal(isPointerHeadingToRect(origin, { x: 700, y: 72 }, menu), true);
  assert.equal(isPointerHeadingToRect(origin, { x: 520, y: 76 }, menu), true);
  assert.equal(isPointerHeadingToRect(origin, { x: 840, y: 59 }, menu), false);
  assert.equal(isPointerHeadingToRect(origin, { x: 900, y: 40 }, menu), false);
});

test("framing follows the swarm in both orientations and ignores removed dots", async () => {
  const { fitScale } = await import("../app/Framing.ts");
  const points = new Float32Array([-1, -1, 1, 1, 40, 40]);
  assert.equal(fitScale(points, 2, 1280, 720, 2), 0.88);
  assert.equal(fitScale(points, 2, 390, 844, 2), 0.88);
  assert.equal(fitScale(points.map(x => x / 2).subarray(0, 4), 2, 800, 800, 2), 1.76);
  assert.equal(fitScale(new Float32Array(), 4, 600, 800, 4), 1);
});

test("framing holds through startup and brief excursions, then eases into a persistent change", async () => {
  const { Framing } = await import("../app/Framing.ts");
  const camera = new Framing(3);
  for (const fit of [0.93, 1.22, 1.34, 1.35, 1.16, 0.97, 0.6, 0.6, 1]) {
    camera.observe(fit);
    camera.advance(0.75);
  }
  assert.equal(camera.scale, 0.94);
  for (let i = 0; i < 3; i++) camera.observe(0.6);
  camera.advance(1 / 60);
  assert.ok(camera.scale < 0.94 && camera.scale > 0.93);
  camera.advance(10);
  assert.ok(Math.abs(camera.scale - 0.6) < 0.001);
  for (let i = 0; i < 8; i++) camera.observe(1.4);
  camera.advance(1);
  assert.ok(camera.scale > 0.6 && camera.scale < 1.4);
});
