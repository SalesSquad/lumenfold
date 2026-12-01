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

export type GestureSpec = {
  freq: number;
  sweep: number;
  start: number;
  drift: number;
  phase: number;
  scale: number;
  hue: number;
};

/** A tapered gesture on one side of the circle. Symmetry does the rest. */
export function makeGesture(radius: number, rand: () => number, spec?: GestureSpec): Pt[] {
  const count = 680;
  const freq = spec ? spec.freq : 1 + Math.floor(rand() * 4);
  const phase = spec ? spec.phase : rand() * Math.PI * 2;
  const angAmp = spec ? spec.sweep : 0.4 + rand() * 0.95;
  const ang0 = spec ? spec.start : -0.35 + rand() * 0.7;
  const drift = spec ? spec.drift : (rand() - 0.5) * 0.9;
  const scale = spec ? spec.scale : 1;
  const pts: Pt[] = [];
  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const env = Math.sin(Math.PI * u);
    const wave = 0.5 + 0.5 * Math.sin(freq * Math.PI * 2 * u + phase);
    const jitter =
      Math.sin(u * 46 + phase) * 0.028 + Math.sin(u * 19 + phase * 1.7) * 0.018;
    const rad = radius * scale * (0.08 + 0.86 * env) * (0.52 + 0.48 * wave) * (1 + jitter);
    const ang = ang0 + Math.sin(u * Math.PI) * angAmp + u * drift;
    pts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
  }
  return pts;
}
