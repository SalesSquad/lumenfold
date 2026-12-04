import { test } from "node:test";
import assert from "node:assert/strict";
import { largeFixtures } from "../../scripts/benchmark-openusd.mjs";
import { sanitizeSource, SOURCE_LIMITS } from "./source.ts";
import { exportOpenUsd, OPENUSD_MAX_BYTES } from "./openusd.ts";

test("maximum bounded graph fixtures export deterministically within budget", () => {
  for (const [name, input] of largeFixtures()) {
    assert.equal(input.nodes.length, SOURCE_LIMITS.nodes);
    assert.ok(input.edges.length <= SOURCE_LIMITS.edges);
    assert.ok(sanitizeSource(input), name);
    const a = exportOpenUsd(input);
    assert.ok(a.bytes <= OPENUSD_MAX_BYTES);
    assert.equal(a.bytes, Buffer.byteLength(a.text));
    assert.equal(/\b(?:NaN|Infinity)\b/.test(a.text), false);
    assert.deepEqual(exportOpenUsd({...input, nodes:[...input.nodes].reverse(), edges:[...input.edges].reverse()}), a);
  }
});
