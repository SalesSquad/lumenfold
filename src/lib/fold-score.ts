import {
  clampSegments,
  isColorMode,
  type ColorMode,
  type GestureSpec,
} from "@/lib/kaleid";

export type FoldScore = {
  title: string;
  line: string;
  segments: number;
  mode: ColorMode;
  strokes: GestureSpec[];
};

function num(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function sanitizeScore(raw: unknown): FoldScore | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  const title = clip(body.title, 42);
  const line = clip(body.line, 120);
  if (!title || !line) return null;
  const mode = isColorMode(body.mode) ? body.mode : "spectrum";
  const strokesIn = Array.isArray(body.strokes) ? body.strokes.slice(0, 3) : [];
  const strokes: GestureSpec[] = strokesIn.map((stroke, index) => {
    const s = (stroke && typeof stroke === "object" ? stroke : {}) as Record<string, unknown>;
    return {
      freq: Math.round(num(s.freq, 1, 5, 2 + (index % 3))),
      sweep: num(s.sweep, 0.25, 1.5, 0.7),
      start: num(s.start, -1.2, 1.2, 0),
      drift: num(s.drift, -0.8, 0.8, 0.1),
      phase: num(s.phase, 0, Math.PI * 2, index),
      scale: num(s.scale, 0.35, 1, 0.85 - index * 0.15),
      hue: num(s.hue, 0, 360, 28 + index * 40),
    };
  });
  if (strokes.length === 0) return null;
  return {
    title,
    line,
    segments: clampSegments(num(body.segments, 3, 12, 6)),
    mode,
    strokes,
  };
}

export function parseScoreText(text: string): FoldScore | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const source = fenced?.[1] ?? text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return sanitizeScore(JSON.parse(source.slice(start, end + 1)));
  } catch {
    return null;
  }
}
