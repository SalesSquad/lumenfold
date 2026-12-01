import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENE_SCHEMA, SCENE_LIMITS, CURRENT_SCENE_KEY, SHELF_KEY, sanitizeScene, migrateFoldScore, cloneScene, updateScene, encodeScene, decodeScene, readCurrentScene, writeCurrentScene, readShelf, saveToShelf, openSharedScene, hashScene, hashText, type StorageLike } from './scene.ts';
const score = { title: 'Light 🌌', line: 'A line', segments: 8, mode: 'jewel', strokes: [{ weave: 'lace', freq: 3, sweep: 2.4, start: 1.4, drift: -2.3, phase: -2.1, scale: 1, hue: 120 }] };
function scene() { return migrateFoldScore(score)!; }
class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}
test('backward migration retains parameters and supports empty v2 canvas', () => {
  const s = scene(); assert.equal(s.schema, SCENE_SCHEMA); assert.equal(s.presentation.segments, 8);
  assert.deepEqual(s.layers[0].spec, score.strokes[0]); assert.deepEqual(s.marks, []);
  assert.equal(sanitizeScene({ schema: 'lumenfold.scene/v3', ...score }), null);
  assert.equal(migrateFoldScore({ title: 'bad' }), null);
  assert.ok(sanitizeScene({ schema: SCENE_SCHEMA }));
});
test('strict sanitization bounds data, strips unknown fields and rejects nonfinite points', () => {
  const s = sanitizeScene({ schema: SCENE_SCHEMA, title: '\u0000 hi ', presentation: { segments: Infinity, mode: 'bad', glow: '2', background: 'url(javascript:foo)' }, layers: Array(50).fill({ id: 'same', spec: { freq: Infinity, weave: 'unknown', hue: -3 } }), marks: [{ points: [{ x: NaN, y: 1 }, { x: 10, y: -10 }, { x: '1', y: 0 }] }], extra: true })!;
  assert.equal(s.title, 'hi'); assert.equal(s.layers.length, 12); assert.equal(new Set(s.layers.map(l => l.id)).size, 12);
  assert.equal(s.presentation.segments, 6); assert.equal(s.presentation.glow, 1); assert.equal(s.presentation.background, '#050406');
  assert.equal(s.layers[0].spec.freq, 3); assert.equal(s.layers[0].spec.hue, 0);
  assert.deepEqual(s.marks[0].points, [{ x: 2, y: -2 }]); assert.equal('extra' in s, false);
  assert.equal(sanitizeScene(null), null);
});
test('point and mark budgets are bounded', () => {
  const s = sanitizeScene({ schema: SCENE_SCHEMA, marks: Array(200).fill({ points: Array(3000).fill({ x: 0.1, y: 0.2 }) }) })!;
  assert.equal(s.marks.reduce((n, m) => n + m.points.length, 0), SCENE_LIMITS.totalPoints);
  assert.ok(s.marks.every(m => m.points.length <= SCENE_LIMITS.pointsPerMark));
});
test('Unicode title and vector marks survive URL round-trip without raster state', () => {
  const s = scene(); s.marks = [{ id: 'ink-1', points: [{ x: 0.123456, y: -0.75 }, { x: 0, y: 1 }], hue: 320, width: 0.01, opacity: 0.7, segments: 7 }];
  const token = encodeScene(s); assert.match(token, /^[A-Za-z0-9_-]+$/); assert.deepEqual(decodeScene(token), s);
  assert.equal(decodeScene('!!!'), null); assert.equal(decodeScene('a'.repeat(SCENE_LIMITS.token + 1)), null);
  const legacy = Buffer.from(JSON.stringify(score), 'utf8').toString('base64url');
  assert.deepEqual(decodeScene(legacy), s.marks.length ? scene() : s);
});
test('cloning and updates do not mutate source, hash is canonical and UTF-8 stable', () => {
  const s = scene(); const copy = cloneScene(s); copy.layers[0].spec.freq = 8; assert.equal(s.layers[0].spec.freq, 3);
  const edited = updateScene(s, d => { d.presentation.glow = 99; }); assert.equal(edited.presentation.glow, 2); assert.equal(s.presentation.glow, 1);
  assert.equal(hashScene(s), hashScene(cloneScene(s))); assert.notEqual(hashScene(s), hashScene(edited));
  assert.equal(hashText('hello'), 'a430d84680aabd0b'); assert.equal(hashText(''), 'cbf29ce484222325');
});
test('shelf newest-first, bounded to 12, deduplicated and shares never overwrite it', () => {
  const storage = new MemoryStorage();
  for (let i = 0; i < 15; i++) saveToShelf(updateScene(scene(), s => { s.title = `Fold ${i}`; }), storage);
  assert.equal(readShelf(storage).length, 12); assert.equal(readShelf(storage)[0].title, 'Fold 14');
  saveToShelf(readShelf(storage)[3], storage); assert.equal(readShelf(storage).length, 12); assert.equal(readShelf(storage)[0].title, 'Fold 11');
  const before = storage.getItem(SHELF_KEY); const shared = openSharedScene(encodeScene(scene()), storage);
  assert.deepEqual(shared, scene()); assert.deepEqual(readCurrentScene(storage), scene()); assert.equal(storage.getItem(SHELF_KEY), before);
  openSharedScene('bad!!', storage); assert.equal(storage.getItem(SHELF_KEY), before);
});
test('storage errors, corrupt JSON, SSR and old current-fold migration', () => {
  const storage = new MemoryStorage(); storage.setItem('lumenfold.fold', JSON.stringify(score)); assert.deepEqual(readCurrentScene(storage), scene());
  storage.setItem(CURRENT_SCENE_KEY, '{bad'); assert.deepEqual(readCurrentScene(storage), scene());
  storage.setItem(SHELF_KEY, '{}'); assert.deepEqual(readShelf(storage), []);
  const denied: StorageLike = { getItem() { throw Error('denied'); }, setItem() { throw Error('quota'); }, removeItem() {} };
  assert.equal(writeCurrentScene(scene(), denied), false); assert.equal(readCurrentScene(denied), null); assert.deepEqual(readShelf(denied), []);
  assert.equal(readCurrentScene(), null); assert.equal(writeCurrentScene(scene()), false);
});
test('all vector marks round-trip with their complete presentation and independent copies', () => {
  const s = scene();
  s.marks = Array.from({ length: 128 }, (_, i) => ({ id: `ink-${i}`, points: [{ x: i / 128, y: i === 0 ? 0 : -i / 128 }], hue: i * 2, width: 0.02, opacity: i / 128, segments: 3 + i % 10 }));
  assert.deepEqual(decodeScene(encodeScene(s)), s);
  const copy = cloneScene(s); copy.marks[0].points[0].x = 1;
  assert.equal(s.marks[0].points[0].x, 0);
});
test('hostile URL data is rejected or rebuilt without prototype or script fields', () => {
  for (const token of ['a', '_w', 'ey', btoa('{bad')]) assert.equal(decodeScene(token), null);
  const raw = JSON.parse('{"schema":"lumenfold.scene/v2","__proto__":{"polluted":true},"title":"<script>text</script>"}');
  const safe = sanitizeScene(raw)!;
  assert.equal(Object.hasOwn(safe, '__proto__'), false);
  assert.equal(Object.getPrototypeOf(safe), Object.prototype);
  assert.equal(safe.title, '<script>text</script>'); // Plain text; consumers must not inject HTML.
  const storage = new MemoryStorage(); writeCurrentScene(scene(), storage);
  const before = storage.getItem(CURRENT_SCENE_KEY);
  assert.equal(openSharedScene('bad!!', storage), null);
  assert.equal(storage.getItem(CURRENT_SCENE_KEY), before);
});
