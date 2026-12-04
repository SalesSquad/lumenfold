import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import init, { center_coordinates } from "./wasm/lumenfold_core.js";
import { parsePdb, EXAMPLES } from "../biogenesis.ts";
import { exportOpenUsd } from "../openusd.ts";
import { largeFixtures } from "../openusd-scale-fixtures.ts";

const ready = init({ module_or_path: readFile(new URL("./wasm/lumenfold_core_bg.wasm", import.meta.url)).then(b => new Uint8Array(b)) });

test("actual WASM ABI rejects invalid input and centers source coordinates", async () => {
  await ready;
  assert.deepEqual([...center_coordinates(new Float64Array([0,-2,3,2,4,3]))], [-1,-3,0,1,3,0]);
  for (const v of [[], [1], [NaN,0,0], [1e6+1,0,0], [Infinity,0,0], new Float64Array(4097*3)])
    assert.throws(() => center_coordinates(Float64Array.from(v)));
});

test("WASM source centering matches reference on deterministic coordinate corpus", async () => {
  await ready;
  let state = 17;
  const rand = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2**32; };
  for (let j = 0; j < 256; j++) {
    const size = j === 255 ? 4096 : 1 + j;
    const v = Float64Array.from({ length: 3 * size }, () => (rand()*2-1)*1e6);
    const center = [0,0,0];
    v.forEach((value,i) => { center[i%3] += value; });
    center.forEach((value,i) => { center[i] = value/size; });
    const expected = v.map((value,i) => { const x = value-center[i%3]; return Math.abs(x)<0.0000005 ? 0 : x; });
    assert.deepEqual(center_coordinates(v), expected, "fixture "+j);
  }
});

test("actual WASM export keeps baseline bytes for PDB and maximum coordinates", async () => {
  await ready;
  const max = largeFixtures().find(([name]) => name === "coordinates")![1];
  for (const source of [parsePdb(EXAMPLES.backbone.input), max]) {
    let calls = 0;
    const centerCoordinates = (v: Float64Array) => { calls++; return center_coordinates(v); };
    assert.deepEqual(exportOpenUsd(source, { centerCoordinates }), exportOpenUsd(source));
    assert.equal(calls, 1);
  }
});
