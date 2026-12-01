import { test } from "node:test";
import assert from "node:assert/strict";
import { artMetrics, finishMark, renderScene } from "./kaleidoscope-engine.ts";
import {
  SCENE_SCHEMA,
  encodeScene,
  decodeScene,
  type VectorMark,
  type LumenfoldScene,
} from "../lib/scene.ts";
import { WEAVES } from "../lib/kaleid.ts";

test("marks are bounded, quantized, independent and survive exact scene sharing", () => {
  const source: VectorMark = {
    id: "pencil",
    points: Array.from({ length: 6000 }, (_, i) => ({ x: i / 6000, y: Math.sin(i / 50) })),
    hue: 32,
    width: 0.009,
    opacity: 0.8,
    segments: 9,
  };
  const result = finishMark(source);
  assert.equal(result.points.length, 512);
  assert.equal(source.points.length, 6000);
  assert.ok(
    result.points.every((p) => Number.isInteger(p.x * 4096) && Number.isInteger(p.y * 4096)),
  );
  const scene: LumenfoldScene = {
    schema: SCENE_SCHEMA,
    title: "Ink",
    line: "A mark",
    presentation: { segments: 3, mode: "ember", frozen: false, glow: 1, background: "#050406" },
    layers: [],
    marks: [result],
  };
  assert.deepEqual(decodeScene(encodeScene(scene)), scene);
  assert.deepEqual(finishMark({ ...source, points: [{ x: 0.1, y: 0.2 }] }).points, [
    { x: 410 / 4096, y: 819 / 4096 },
  ]);
});
test("each family repaints folded geometry through fallback without browser globals", async () => {
  for (const family of WEAVES) {
    let lines = 0,
      dots = 0;
    const c = {
      fillRect() {},
      save() {},
      restore() {},
      translate() {},
      scale() {},
      beginPath() {},
      moveTo() {
        lines++;
      },
      lineTo() {},
      stroke() {},
      arc() {
        dots++;
      },
      fill() {},
    };
    const canvas = {
      width: 2048,
      height: 2048,
      getContext: () => c,
    } as unknown as HTMLCanvasElement;
    const scene: LumenfoldScene = {
      schema: SCENE_SCHEMA,
      title: "Test",
      line: "",
      presentation: { segments: 7, mode: "jewel", frozen: false, glow: 1, background: "#050406" },
      marks: [],
      layers: [
        {
          id: "one",
          visible: true,
          opacity: 1,
          spec: {
            weave: family.id,
            freq: 5,
            sweep: 0.7,
            start: 1.4,
            drift: -2.3,
            phase: 2.1,
            scale: 0.8,
            hue: 32,
          },
        },
      ],
    };
    assert.equal(await renderScene(canvas, scene), "js");
    if (family.id === "lace" || family.id === "seed") assert.ok(dots > 14);
    else assert.ok(lines >= 14);
  }
});

test("art field stays between title and dock in landscape and portrait", () => {
  const desktop = artMetrics(1280, 800);
  assert.deepEqual(desktop, { cx: 640, cy: 416, radius: 272 });
  assert.ok(desktop.cy - desktop.radius >= 140);
  assert.ok(desktop.cy + desktop.radius <= 700);

  const mobile = artMetrics(390, 844);
  assert.equal(mobile.cx, 195);
  assert.equal(mobile.cy, 405.12);
  assert.equal(mobile.radius, 171.6);
  assert.ok(mobile.cy - mobile.radius >= 220);
  assert.ok(mobile.cy + mobile.radius <= 590);
});
