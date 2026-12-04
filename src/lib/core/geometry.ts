import { makeWeave, WEAVES, symmetricPoints, type GestureSpec, type Pt } from '../kaleid.ts';
export type { GestureSpec, Pt } from '../kaleid.ts';
export type Geometry = { paths: Pt[][]; dust: boolean; folded: true; backend: 'wasm' | 'js' };
export type GeometryBackend = Pick<typeof import('./wasm/lumenfold_core.js'), 'geometry'>;
export type GeometryLoader = () => Promise<GeometryBackend>;

function validate(spec: GestureSpec, radius: number, segments: number) {
  const ranges: [number, number, number][] = [[spec.freq, 1, 12], [spec.sweep, -3, 8], [spec.start, -8, 8], [spec.drift, -8, 8], [spec.phase, -3.2, Math.PI * 2], [spec.scale, 0.35, 1], [spec.hue, 0, 360], [radius, 0, 100000]];
  if (!WEAVES.some(w => w.id === spec.weave) || ranges.some(([n, lo, hi]) => !Number.isFinite(n) || n < lo || n > hi) || !Number.isInteger(segments) || segments < 3 || segments > 12) throw new RangeError('Invalid geometry parameters');
}
export function foldPoints(points: readonly Pt[], segments: number): Pt[][] {
  if (!Number.isInteger(segments) || segments < 3 || segments > 12 || points.length > 16384 || !finitePoints(points)) throw new RangeError('Invalid fold');
  const paths: Pt[][] = Array.from({ length: segments * 2 }, () => []);
  for (const p of points) symmetricPoints(p.x, p.y, segments).forEach((pt, i) => paths[i].push(pt));
  if (!paths.every(finitePoints)) throw new RangeError('Fold overflow');
  return paths;
}
export function finitePoints(points: readonly Pt[]): boolean { return points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)); }
export function generateGeometryJS(spec: GestureSpec, radius: number, segments: number): Geometry {
  validate(spec, radius, segments);
  const drawing = makeWeave(radius, spec);
  if (!finitePoints(drawing.pts)) throw new RangeError('Non-finite geometry');
  return { paths: foldPoints(drawing.pts, segments), dust: drawing.dust, folded: true, backend: 'js' };
}
/** Arc-length sampling; identical endpoint/count semantics to Rust. */
export function resampleStroke(points: readonly Pt[], count: number): Pt[] {
  if (!Number.isInteger(count) || count < 1 || count > 16384 || points.length > 16384 || !finitePoints(points)) throw new RangeError('Invalid stroke');
  if (!points.length) return [];
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const total = lengths[lengths.length - 1];
  if (!Number.isFinite(total)) throw new RangeError('Stroke length overflow');
  if (count === 1 || total === 0) return Array.from({ length: count }, () => ({ ...points[0] }));
  let j = 1;
  return Array.from({ length: count }, (_, i) => {
    const d = total * (i / (count - 1));
    while (j < lengths.length - 1 && lengths[j] < d) j++;
    const span = lengths[j] - lengths[j - 1]; const t = span === 0 ? 0 : (d - lengths[j - 1]) / span;
    return { x: points[j - 1].x + (points[j].x - points[j - 1].x) * t, y: points[j - 1].y + (points[j].y - points[j - 1].y) * t };
  });
}
export function quantizeStroke(points: readonly Pt[], step = 1 / 4096): Pt[] {
  if (!Number.isFinite(step) || step < 1e-6 || step > 1e6 || points.length > 16384 || !finitePoints(points)) throw new RangeError('Invalid quantization');
  const result = points.map(p => ({ x: Math.floor(p.x / step + 0.5) * step, y: Math.floor(p.y / step + 0.5) * step }));
  if (!finitePoints(result)) throw new RangeError('Quantization overflow');
  return result;
}
let browserBackend: Promise<GeometryBackend> | undefined;
let loadedCenter: ((values: Float64Array) => Float64Array) | undefined;
/** No new initialization or network request on export; optional cached backend only. */
export function getLoadedCenterCoordinates() { return loadedCenter; }
async function loadBrowserBackend(): Promise<GeometryBackend> {
  if (typeof window === 'undefined') throw new Error('WASM initialization is client-only');
  browserBackend ??= (async () => {
    const module = await import('./wasm/lumenfold_core.js');
    // Vite emits a hashed asset; never relies on the server's import.meta.url or filesystem.
    const { default: url } = await import('./wasm/lumenfold_core_bg.wasm?url');
    await module.default({ module_or_path: url });
    if ('center_coordinates' in module && typeof module.center_coordinates === 'function')
      loadedCenter = module.center_coordinates;
    return module;
  })();
  return browserBackend;
}
/** Injected loader permits Node tests; failed browser init is cached, avoiding per-frame retries. */
export async function generateGeometry(spec: GestureSpec, radius: number, segments: number, loader: GeometryLoader = loadBrowserBackend): Promise<Geometry> {
  validate(spec, radius, segments);
  try {
    const backend = await loader();
    const values = backend.geometry(WEAVES.findIndex(w => w.id === spec.weave), new Float64Array([spec.freq, spec.sweep, spec.start, spec.drift, spec.phase, spec.scale, spec.hue]), radius, segments);
    const stride = values.length / (segments * 2);
    if (!values.length || values.length > 16384 * segments * 4 || !Number.isInteger(stride) || stride % 2 !== 0 || !values.every(Number.isFinite)) throw new Error('Invalid WASM geometry');
    const paths = Array.from({ length: segments * 2 }, (_, path) => {
      const points: Pt[] = [];
      for (let i = path * stride; i < (path + 1) * stride; i += 2) points.push({ x: values[i], y: values[i + 1] });
      return points;
    });
    return { paths, dust: spec.weave === 'seed' || spec.weave === 'lace', folded: true, backend: 'wasm' };
  } catch { return generateGeometryJS(spec, radius, segments); }
}
