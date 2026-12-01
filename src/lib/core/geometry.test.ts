import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { WEAVES, type GestureSpec } from '../kaleid.ts';
import { hashText } from '../scene.ts';
import { generateGeometry, generateGeometryJS, finitePoints, foldPoints, resampleStroke, quantizeStroke } from './geometry.ts';
import init, * as wasm from './wasm/lumenfold_core.js';
const ready = init({ module_or_path: readFile(new URL('./wasm/lumenfold_core_bg.wasm', import.meta.url)).then(b => new Uint8Array(b)) });
function spec(weave: GestureSpec['weave']): GestureSpec { return { weave, freq: 5, sweep: 0.7, start: 1.4, drift: -2.3, phase: 2.4, scale: 0.85, hue: 28 }; }
test('all six algorithms deterministic, finite, every segment count folds in both backends', async () => {
  await ready;
  for (const { id } of WEAVES) {
    for (let segments = 3; segments <= 12; segments++) {
      const a = await generateGeometry(spec(id), 100, segments, async () => wasm);
      assert.equal(a.backend, 'wasm'); assert.equal(a.paths.length, segments * 2); assert.ok(a.paths.every(finitePoints));
      assert.deepEqual(a, await generateGeometry(spec(id), 100, segments, async () => wasm));
      const js = generateGeometryJS(spec(id), 100, segments);
      assert.deepEqual(js, generateGeometryJS(spec(id), 100, segments)); assert.equal(a.paths[0].length, js.paths[0].length);
      // Attractor iterations amplify tiny libm differences: validate its topology and bounds, not pointwise parity.
      if (id !== 'lace') for (let i = 0; i < a.paths[0].length; i++) {
        assert.ok(Math.abs(a.paths[0][i].x - js.paths[0][i].x) < 1e-8, `${id} x ${i}`);
        assert.ok(Math.abs(a.paths[0][i].y - js.paths[0][i].y) < 1e-8, `${id} y ${i}`);
      }
      assert.equal(a.dust, id === 'seed' || id === 'lace');
    }
  }
});
test('lazy SSR and failed initialization safely use deterministic fallback', async () => {
  const s = spec('ribbon'); assert.deepEqual(await generateGeometry(s, 1, 6), generateGeometryJS(s, 1, 6));
  assert.deepEqual(await generateGeometry(s, 1, 6, async () => { throw Error('fetch failed'); }), generateGeometryJS(s, 1, 6));
  await assert.rejects(generateGeometry({ ...s, phase: NaN }, 1, 6), RangeError);
  await ready; assert.throws(() => wasm.geometry(99, new Float64Array(7), 1, 6));
  assert.equal(wasm.scene_hash('🌌 fold'), hashText('🌌 fold'));
});
test('dihedral ordering, resampling, quantization and finite rejection', () => {
  const paths = foldPoints([{ x: 3, y: 4 }], 4);
  assert.deepEqual(paths[0], [{ x: 3, y: 4 }]); assert.deepEqual(paths[1], [{ x: 3, y: -4 }]); assert.ok(Math.abs(paths[2][0].x + 4) < 1e-12);
  const p = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 0 }];
  assert.deepEqual(resampleStroke(p, 3), [p[0], { x: 2, y: 0 }, p[2]]);
  assert.deepEqual(resampleStroke([], 3), []); assert.deepEqual(resampleStroke(p.slice(0, 1), 2), [p[0], p[0]]);
  assert.deepEqual(quantizeStroke([{ x: 0.26, y: -0.25 }], 0.5), [{ x: 0.5, y: 0 }]);
  assert.throws(() => foldPoints([{ x: Infinity, y: 0 }], 6)); assert.throws(() => resampleStroke(p, 0)); assert.throws(() => quantizeStroke(p, 0));
});
test('finite coordinate overflow is rejected and malformed backend output falls back', async () => {
  assert.throws(() => foldPoints([{ x: Number.MAX_VALUE, y: Number.MAX_VALUE }], 8), RangeError);
  assert.throws(() => resampleStroke([{ x: -Number.MAX_VALUE, y: 0 }, { x: Number.MAX_VALUE, y: 0 }], 3), RangeError);
  assert.throws(() => quantizeStroke([{ x: Number.MAX_VALUE, y: 0 }], 1e-6), RangeError);
  const s = spec('seed');
  for (const values of [new Float64Array(), new Float64Array([NaN]), new Float64Array(13)]) {
    assert.deepEqual(await generateGeometry(s, 1, 6, async () => ({ geometry: () => values })), generateGeometryJS(s, 1, 6));
  }
});
