import { hashText } from "./hash.ts";
export { hashText } from "./hash.ts";
import { sanitizeSourceMetadata, type SourceMetadata } from "./source.ts";
import { isColorMode, isWeave, type ColorMode, type GestureSpec, type Pt } from "./kaleid.ts";
import type { FoldScore } from "./fold-score.ts";

export const SCENE_SCHEMA = "lumenfold.scene/v2" as const;
export const CURRENT_SCENE_KEY = "lumenfold.scene.v2";
export const SHELF_KEY = "lumenfold.shelf.v2";
export const SCENE_LIMITS = {
  layers: 12,
  marks: 128,
  pointsPerMark: 2048,
  totalPoints: 16384,
  token: 2_000_000,
  shelf: 12,
} as const;
export type Presentation = {
  segments: number;
  mode: ColorMode;
  frozen: boolean;
  glow: number;
  background: string;
};
export type GeneratedLayer = { id: string; spec: GestureSpec; opacity: number; visible: boolean };
/** Coordinates normalized to stage radius, centered at (0,0). Never pixels or raster snapshots. */
export type VectorMark = {
  topology?: "dots" | "segments";
  id: string;
  points: Pt[];
  hue: number;
  width: number;
  opacity: number;
  segments: number;
};
export type LumenfoldScene = {
  schema: typeof SCENE_SCHEMA;
  source?: SourceMetadata;
  title: string;
  line: string;
  presentation: Presentation;
  layers: GeneratedLayer[];
  marks: VectorMark[];
};
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const text = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/gu, " ")
        .trim()
        .slice(0, max)
    : "";
const segments = (v: unknown) => Math.round(num(v, 3, 12, 6));
function specOf(raw: unknown): GestureSpec {
  const s = record(raw);
  return {
    weave: isWeave(s.weave) ? s.weave : "ribbon",
    freq: Math.round(num(s.freq, 1, 12, 3)),
    sweep: num(s.sweep, -3, 8, 0.7),
    start: num(s.start, -8, 8, 0),
    drift: num(s.drift, -8, 8, 0.1),
    phase: num(s.phase, -3.2, Math.PI * 2, 0),
    scale: num(s.scale, 0.35, 1, 0.85),
    hue: num(s.hue, 0, 360, 28),
  };
}
function identifier(v: unknown, fallback: string, used: Set<string>) {
  let id = typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v) ? v : fallback;
  if (used.has(id)) id = fallback;
  while (used.has(id)) id += "_";
  used.add(id);
  return id;
}
/** Reject unknown versions. Known fields are rebuilt; no unknown keys/prototypes are retained. */
export function sanitizeScene(raw: unknown): LumenfoldScene | null {
  const body = record(raw);
  if (body.schema !== SCENE_SCHEMA) return body.schema === undefined ? migrateFoldScore(raw) : null;
  const p = record(body.presentation);
  const used = new Set<string>();
  const layers: GeneratedLayer[] = (Array.isArray(body.layers) ? body.layers : [])
    .slice(0, SCENE_LIMITS.layers)
    .map((v, i) => {
      const layer = record(v);
      return {
        id: identifier(layer.id, `layer-${i}`, used),
        spec: specOf(layer.spec),
        opacity: num(layer.opacity, 0, 1, 1),
        visible: layer.visible !== false,
      };
    });
  let remaining: number = SCENE_LIMITS.totalPoints;
  const marks: VectorMark[] = [];
  for (const v of (Array.isArray(body.marks) ? body.marks : []).slice(0, SCENE_LIMITS.marks)) {
    const m = record(v);
    const points: Pt[] = [];
    for (const value of (Array.isArray(m.points) ? m.points : []).slice(
      0,
      Math.min(remaining, SCENE_LIMITS.pointsPerMark),
    )) {
      const pt = record(value);
      if (
        typeof pt.x !== "number" ||
        typeof pt.y !== "number" ||
        !Number.isFinite(pt.x) ||
        !Number.isFinite(pt.y)
      )
        continue;
      points.push({ x: Math.max(-2, Math.min(2, pt.x)), y: Math.max(-2, Math.min(2, pt.y)) });
    }
    if (!points.length) continue;
    remaining -= points.length;
    marks.push({
      id: identifier(m.id, `mark-${marks.length}`, used),
      points,
      hue: num(m.hue, 0, 360, 28),
      width: num(m.width, 0.001, 0.1, 0.008),
      opacity: num(m.opacity, 0, 1, 1),
      segments: segments(m.segments ?? p.segments),
      ...(m.topology === "dots" || m.topology === "segments" ? { topology: m.topology } : {}),
    });
  }
  return {
    schema: SCENE_SCHEMA,
    title: text(body.title, 80) || "Untitled fold",
    line: text(body.line, 240),
    presentation: {
      segments: segments(p.segments),
      mode: isColorMode(p.mode) ? p.mode : "spectrum",
      frozen: p.frozen === true,
      glow: num(p.glow, 0, 2, 1),
      background:
        typeof p.background === "string" && /^#[0-9a-f]{6}$/i.test(p.background)
          ? p.background.toLowerCase()
          : "#050406",
    },
    layers,
    marks,
    ...(sanitizeSourceMetadata(body.source)
      ? { source: sanitizeSourceMetadata(body.source)! }
      : {}),
  };
}
export function migrateFoldScore(raw: unknown): LumenfoldScene | null {
  const s = record(raw);
  if (
    s.schema !== undefined ||
    !Array.isArray(s.strokes) ||
    !s.strokes.length ||
    !text(s.title, 80)
  )
    return null;
  return sanitizeScene({
    schema: SCENE_SCHEMA,
    title: s.title,
    line: s.line,
    presentation: { segments: s.segments, mode: s.mode },
    layers: s.strokes.slice(0, 3).map((spec, i) => ({ id: `layer-${i}`, spec })),
    marks: [],
  });
}
export function sceneFromScore(score: FoldScore): LumenfoldScene {
  const scene = migrateFoldScore(score);
  if (!scene) throw new TypeError("Invalid FoldScore");
  return scene;
}
export function cloneScene(scene: LumenfoldScene): LumenfoldScene {
  const copy = sanitizeScene(scene);
  if (!copy) throw new TypeError("Invalid scene");
  return copy;
}
/** Callback receives a deep copy. The result is sanitized again before returning. */
export function updateScene(
  scene: LumenfoldScene,
  edit: (draft: LumenfoldScene) => void,
): LumenfoldScene {
  const draft = cloneScene(scene);
  edit(draft);
  return cloneScene(draft);
}
export function canonicalScene(scene: LumenfoldScene): string {
  return JSON.stringify(cloneScene(scene));
}
/** Stable UTF-8 FNV-1a 64-bit, same contract as Rust scene_hash. Not a security hash. */
export function hashScene(scene: LumenfoldScene): string {
  return hashText(canonicalScene(scene));
}
export function encodeScene(scene: LumenfoldScene): string {
  const bytes = new TextEncoder().encode(canonicalScene(scene));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const token = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  if (token.length > SCENE_LIMITS.token) throw new RangeError("Scene exceeds URL encoding limit");
  return token;
}
export function decodeScene(token: string): LumenfoldScene | null {
  if (!token || token.length > SCENE_LIMITS.token || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const binary = atob(
      token.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (token.length % 4)) % 4),
    );
    return sanitizeScene(
      JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          Uint8Array.from(binary, (c) => c.charCodeAt(0)),
        ),
      ),
    );
  } catch {
    return null;
  }
}
function browserStorage(): StorageLike | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
function read(key: string, storage: StorageLike | undefined): unknown {
  try {
    const value = storage?.getItem(key);
    return value && value.length <= SCENE_LIMITS.token * (key === SHELF_KEY ? 12 : 1)
      ? JSON.parse(value)
      : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown, storage: StorageLike | undefined): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function readCurrentScene(storage = browserStorage()): LumenfoldScene | null {
  return (
    sanitizeScene(read(CURRENT_SCENE_KEY, storage)) ??
    migrateFoldScore(read("lumenfold.fold", storage))
  );
}
export function writeCurrentScene(scene: LumenfoldScene, storage = browserStorage()): boolean {
  return write(CURRENT_SCENE_KEY, cloneScene(scene), storage);
}
export function readShelf(storage = browserStorage()): LumenfoldScene[] {
  const raw = read(SHELF_KEY, storage);
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const scenes: LumenfoldScene[] = [];
  for (const value of raw.slice(0, 128)) {
    const scene = sanitizeScene(value);
    if (!scene) continue;
    const canonical = canonicalScene(scene);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    scenes.push(scene);
    if (scenes.length === SCENE_LIMITS.shelf) break;
  }
  return scenes;
}
/** Explicit save only. Equality uses canonical bytes so hash collisions cannot lose a fold. */
export function saveToShelf(scene: LumenfoldScene, storage = browserStorage()): boolean {
  const safe = cloneScene(scene);
  const key = canonicalScene(safe);
  return write(
    SHELF_KEY,
    [safe, ...readShelf(storage).filter((item) => canonicalScene(item) !== key)].slice(
      0,
      SCENE_LIMITS.shelf,
    ),
    storage,
  );
}
/** A shared scene becomes current only; shelf changes require an explicit saveToShelf call. */
export function openSharedScene(token: string, storage = browserStorage()): LumenfoldScene | null {
  const scene = decodeScene(token);
  if (scene) writeCurrentScene(scene, storage);
  return scene;
}
