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

test("zoom stays fixed until input, eases after scrolling and stops exactly", async () => {
  const { Framing } = await import("../app/Framing.ts");
  const camera = new Framing(0.22);
  for (let i = 0; i < 2400; i++) assert.equal(camera.advance(1 / 60), 0.22);
  camera.scroll(-120);
  const first = camera.advance(1 / 60);
  assert.ok(first > 0.22 && first < 0.24);
  for (let i = 0; i < 60; i++) camera.advance(1 / 60);
  const settled = camera.scale;
  assert.ok(settled > first);
  assert.equal(camera.advance(60), settled);
  camera.scroll(240);
  for (let i = 0; i < 60; i++) camera.advance(1 / 60);
  assert.ok(camera.scale < 0.22);
  camera.reset();
  for (let i = 0; i < 60; i++) camera.advance(1 / 60);
  assert.equal(camera.scale, 0.22);
});

test("small trackpad deltas accumulate like the same wheel distance", async () => {
  const { Framing } = await import("../app/Framing.ts");
  const wheel = new Framing(1);
  const trackpad = new Framing(1);
  wheel.scroll(120);
  for (let i = 0; i < 60; i++) {
    trackpad.scroll(2);
    trackpad.advance(1 / 60);
    wheel.advance(1 / 60);
  }
  for (let i = 0; i < 60; i++) trackpad.advance(1 / 60);
  assert.ok(Math.abs(trackpad.scale - wheel.scale) < 1e-12);
});
