export const MODES = [
  { id: "spectrum", label: "Spectrum" },
  { id: "jewel", label: "Jewel" },
  { id: "aurora", label: "Aurora" },
  { id: "ember", label: "Ember" },
  { id: "prism", label: "Prism" },
] as const;

export type ColorMode = (typeof MODES)[number]["id"];

export const SEGMENT_MIN = 3;
export const SEGMENT_MAX = 12;

export type Pt = { x: number; y: number };

const JEWELS = [348, 24, 42, 158, 196, 268];

export function clampSegments(n: number): number {
  return Math.min(SEGMENT_MAX, Math.max(SEGMENT_MIN, Math.round(n)));
}

export function isColorMode(value: unknown): value is ColorMode {
  return MODES.some((mode) => mode.id === value);
}

export function hsl(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  return `hsl(${hue} ${s}% ${l}%)`;
}

export function strokeColor(
  mode: ColorMode,
  hueShift: number,
  travel: number,
  radiusNorm: number,
  time: number,
): { h: number; s: number; l: number } {
  switch (mode) {
    case "jewel": {
      const i = Math.abs(Math.floor(travel / 90 + hueShift / 60)) % JEWELS.length;
      return { h: JEWELS[i], s: 74, l: 60 };
    }
    case "aurora":
      return {
        h: 168 + Math.sin(time * 0.7 + hueShift * 0.02) * 28 + radiusNorm * 36,
        s: 68,
        l: 62,
      };
    case "ember":
      return {
        h: 16 + Math.sin(travel * 0.01 + time * 0.8) * 14 + radiusNorm * 18,
        s: 86,
        l: 58,
      };
    case "prism":
      return { h: hueShift + radiusNorm * 40, s: 80, l: 62 };
    default:
      return {
        h: hueShift + time * 28 + travel * 0.35 + radiusNorm * 70,
        s: 78,
        l: 62,
      };
  }
}

/** Rotational copies plus their mirror. `segments` is the fold count. */
export function symmetricPoints(x: number, y: number, segments: number): Pt[] {
  const out: Pt[] = [];
  const step = (Math.PI * 2) / segments;
  for (let i = 0; i < segments; i++) {
    const a = step * i;
    const c = Math.cos(a);
    const s = Math.sin(a);
    out.push({ x: x * c - y * s, y: x * s + y * c });
    const y2 = -y;
    out.push({ x: x * c - y2 * s, y: x * s + y2 * c });
  }
  return out;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const WEAVES = [
  { id: "ribbon", label: "Ribbon", line: "One gesture, folded until it meets itself." },
  { id: "spiro", label: "Spiro", line: "A wheel turning inside a wheel." },
  { id: "pendulum", label: "Pendulum", line: "Two swings, dying down together." },
  { id: "petal", label: "Petal", line: "One polar curve, stretched into a flower." },
  { id: "seed", label: "Seed", line: "Packed by the golden angle." },
  { id: "lace", label: "Lace", line: "A strange attractor, point by point." },
] as const;

export type Weave = (typeof WEAVES)[number]["id"];

export function isWeave(value: unknown): value is Weave {
  return WEAVES.some((item) => item.id === value);
}

export function weaveOf(weave: unknown): Weave {
  return isWeave(weave) ? weave : "ribbon";
}
export type GestureSpec = {
  weave: Weave;
  freq: number;
  sweep: number;
  start: number;
  drift: number;
  phase: number;
  scale: number;
  hue: number;
};

export type WeaveDrawing = {
  pts: Pt[];
  dust: boolean;
  folded: boolean;
};

function fit(pts: Pt[], radius: number): Pt[] {
  let max = 0;
  for (const pt of pts) max = Math.max(max, Math.hypot(pt.x, pt.y));
  if (max < 1e-4) return pts;
  const scale = radius / max;
  return pts.map((pt) => ({ x: pt.x * scale, y: pt.y * scale }));
}

/** A tapered gesture on one side of the circle. Symmetry does the rest. */
export function makeGesture(radius: number, rand: () => number, spec?: GestureSpec): Pt[] {
  const count = 680;
  const freq = spec ? Math.min(6, Math.max(1, Math.round(spec.freq))) : 1 + Math.floor(rand() * 4);
  const phase = spec ? spec.phase : rand() * Math.PI * 2;
  const angAmp = spec ? Math.min(1.35, Math.abs(spec.sweep)) : 0.4 + rand() * 0.95;
  const ang0 = spec ? Math.max(-1.1, Math.min(1.1, spec.start)) : -0.35 + rand() * 0.7;
  const drift = spec ? Math.max(-0.8, Math.min(0.8, spec.drift)) : (rand() - 0.5) * 0.9;
  const scale = spec ? spec.scale : 1;
  const pts: Pt[] = [];
  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const env = Math.sin(Math.PI * u);
    const wave = 0.5 + 0.5 * Math.sin(freq * Math.PI * 2 * u + phase);
    const jitter = Math.sin(u * 46 + phase) * 0.028 + Math.sin(u * 19 + phase * 1.7) * 0.018;
    const rad = radius * scale * (0.08 + 0.86 * env) * (0.52 + 0.48 * wave) * (1 + jitter);
    const ang = ang0 + Math.sin(u * Math.PI) * angAmp + u * drift;
    pts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
  }
  return pts;
}

function spiroPoints(spec: GestureSpec): Pt[] {
  const k = Math.max(3, Math.round(spec.freq));
  const ring = 1;
  const wheel = ring / k;
  const pen = Math.max(0.25, Math.min(1.6, Math.abs(spec.sweep))) * wheel;
  const count = 760;
  const pts: Pt[] = [];
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * Math.PI * 2;
    const arm = ((ring - wheel) / wheel) * t + spec.phase;
    pts.push({
      x: (ring - wheel) * Math.cos(t) + pen * Math.cos(arm),
      y: (ring - wheel) * Math.sin(t) - pen * Math.sin(arm),
    });
  }
  return pts;
}

function pendulumPoints(spec: GestureSpec): Pt[] {
  const a = Math.max(2, Math.round(Math.abs(spec.freq)));
  const b = Math.max(2, Math.round(Math.abs(spec.sweep)));
  const decay = Math.max(0.012, Math.min(0.05, Math.abs(spec.drift) || 0.02));
  const count = 1100;
  const pts: Pt[] = [];
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * Math.PI * 2 * 8;
    const env = Math.exp(-decay * t);
    const x = Math.sin(a * t + spec.phase) * env + Math.sin((a + b) * 0.5 * t) * env * 0.45;
    const y = Math.sin(b * t) * env;
    pts.push({ x, y });
  }
  return pts;
}

function petalPoints(spec: GestureSpec): Pt[] {
  const m = Math.max(3, Math.round(spec.freq));
  const n1 = Math.max(0.3, Math.abs(spec.sweep) || 0.8);
  const n2 = Math.max(0.3, Math.abs(spec.start) || 1);
  const n3 = Math.max(0.3, Math.abs(spec.drift) || 1);
  const count = 720;
  const pts: Pt[] = [];
  for (let i = 0; i <= count; i++) {
    const phi = (i / count) * Math.PI * 2;
    const t1 = Math.abs(Math.cos((m * phi) / 4)) ** n2;
    const t2 = Math.abs(Math.sin((m * phi) / 4)) ** n3;
    let r = (t1 + t2) ** (-1 / n1);
    if (!Number.isFinite(r)) r = 0;
    r = Math.min(r, 6);
    pts.push({ x: Math.cos(phi + spec.phase) * r, y: Math.sin(phi + spec.phase) * r });
  }
  return pts;
}

function seedPoints(spec: GestureSpec): Pt[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const count = 240;
  const pts: Pt[] = [];
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const ang = i * golden + spec.phase;
    const rad = Math.sqrt(u);
    pts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
  }
  return pts;
}

function lacePoints(spec: GestureSpec): Pt[] {
  const a = spec.start;
  const b = spec.drift;
  const c = spec.sweep;
  const d = spec.phase;
  let x = 0.1;
  let y = 0.1;
  const pts: Pt[] = [];
  for (let i = 0; i < 1100; i++) {
    const nx = Math.sin(a * y) - Math.cos(b * x);
    const ny = Math.sin(c * x) - Math.cos(d * y);
    x = nx;
    y = ny;
    if (i > 24) pts.push({ x, y });
  }
  return pts;
}

/** Draw the curve named by `spec.weave`. Figures are already whole; ribbons still want a mirror. */
export function makeWeave(radius: number, spec: GestureSpec): WeaveDrawing {
  const weave = weaveOf(spec.weave);
  if (weave === "ribbon") {
    return { pts: makeGesture(radius, () => 0, spec), dust: false, folded: true };
  }
  const raw =
    weave === "spiro"
      ? spiroPoints(spec)
      : weave === "pendulum"
        ? pendulumPoints(spec)
        : weave === "petal"
          ? petalPoints(spec)
          : weave === "seed"
            ? seedPoints(spec)
            : lacePoints(spec);
  const dust = weave === "seed" || weave === "lace";
  return { pts: fit(raw, radius * spec.scale * 0.92), dust, folded: false };
}

