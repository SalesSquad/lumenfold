import {
  clampSegments,
  isColorMode,
  WEAVES,
  weaveOf,
  type ColorMode,
  type GestureSpec,
  type Weave,
} from "@/lib/kaleid";

export type FoldScore = {
  title: string;
  line: string;
  segments: number;
  mode: ColorMode;
  strokes: GestureSpec[];
};

const STORE_KEY = "lumenfold.fold";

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
      freq: Math.round(num(s.freq, 1, 12, 2 + (index % 3))),
      sweep: num(s.sweep, -3, 8, 0.7),
      start: num(s.start, -8, 8, 0),
      drift: num(s.drift, -8, 8, 0.1),
      phase: num(s.phase, -3.2, Math.PI * 2, index),
      scale: num(s.scale, 0.35, 1, 0.85 - index * 0.15),
      hue: num(s.hue, 0, 360, 28 + index * 40),
      weave: weaveOf(s.weave),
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

const LACE_BOOK: [number, number, number, number][] = [
  [1.4, -2.3, 2.4, -2.1],
  [2.01, -2.53, 1.61, -0.33],
  [-2.7, -0.09, -0.86, -2.2],
  [1.7, 1.7, 0.6, 1.2],
  [-2.24, 0.43, -0.65, -2.43],
  [1.56, -0.37, 1.4, -1.63],
];

const PETAL_BOOK = [
  { n1: 0.5, n2: 0.5, n3: 4 },
  { n1: 1, n2: 1, n3: 1 },
  { n1: 0.7, n2: 1.7, n3: 1.7 },
  { n1: 0.45, n2: 0.45, n3: 0.45 },
  { n1: 1.15, n2: 0.6, n3: 6 },
];

const PENDULUM_BOOK = [
  [2, 3],
  [3, 4],
  [3, 5],
  [4, 5],
  [5, 7],
];

function weaveLine(weave: Weave): string {
  return WEAVES.find((item) => item.id === weave)?.line ?? WEAVES[0].line;
}

/** A local fold in one algorithm, so a tap can show the idea without asking Grok. */
export function sproutScore(
  weave: Weave,
  segments: number,
  mode: ColorMode,
  rand: () => number,
): FoldScore {
  const folds = clampSegments(segments);
  const hue = Math.floor(rand() * 360);
  let title: string = WEAVES.find((item) => item.id === weave)?.label ?? "Ribbon";
  let strokes: GestureSpec[];

  if (weave === "ribbon") {
    strokes = [0, 1].map((index) => ({
      weave,
      freq: 1 + Math.floor(rand() * 4),
      sweep: 0.45 + rand() * 0.7,
      start: -0.4 + rand() * 0.8,
      drift: (rand() - 0.5) * 0.7,
      phase: rand() * Math.PI * 2,
      scale: index === 0 ? 1 : 0.62 + rand() * 0.2,
      hue: (hue + index * 36) % 360,
    }));
  } else if (weave === "spiro") {
    title = `${folds}-tooth spiro`;
    strokes = [
      {
        weave,
        freq: folds,
        sweep: 0.5 + rand() * 0.85,
        start: 0,
        drift: 0,
        phase: rand() * Math.PI * 2,
        scale: 1,
        hue,
      },
    ];
  } else if (weave === "pendulum") {
    const pair = PENDULUM_BOOK[Math.floor(rand() * PENDULUM_BOOK.length)];
    strokes = [
      {
        weave,
        freq: pair[0],
        sweep: pair[1],
        start: 0,
        drift: 0.032 + rand() * 0.012,
        phase: rand() * Math.PI * 2,
        scale: 1,
        hue,
      },
    ];
  } else if (weave === "petal") {
    const kind = PETAL_BOOK[Math.floor(rand() * PETAL_BOOK.length)];
    title = `${folds}-petal`;
    strokes = [
      {
        weave,
        freq: folds,
        sweep: kind.n1,
        start: kind.n2,
        drift: kind.n3,
        phase: rand() * Math.PI * 2,
        scale: 1,
        hue,
      },
    ];
  } else if (weave === "seed") {
    strokes = [
      {
        weave,
        freq: 1,
        sweep: 1,
        start: 0,
        drift: 0,
        phase: rand() * Math.PI * 2,
        scale: 1,
        hue,
      },
    ];
  } else {
    const book = LACE_BOOK[Math.floor(rand() * LACE_BOOK.length)];
    const jitter = () => (rand() - 0.5) * 0.12;
    strokes = [
      {
        weave: "lace",
        freq: 1,
        sweep: book[2] + jitter(),
        start: book[0] + jitter(),
        drift: book[1] + jitter(),
        phase: book[3] + jitter(),
        scale: 1,
        hue,
      },
    ];
  }

  return {
    title,
    line: weaveLine(weave),
    segments: folds,
    mode,
    strokes,
  };
}

export function encodeScore(score: FoldScore): string {
  const bytes = new TextEncoder().encode(JSON.stringify(score));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeScore(token: string): FoldScore | null {
  try {
    const pad = token.length % 4 === 0 ? "" : "=".repeat(4 - (token.length % 4));
    const b64 = token.replace(/-/g, "+").replace(/_/g, "/") + pad;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) & 255;
    return sanitizeScore(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

export function readFoldHash(): FoldScore | null {
  if (typeof window === "undefined") return null;
  const match = window.location.hash.match(/fold=([A-Za-z0-9_-]+)/);
  return match ? decodeScore(match[1]) : null;
}

export function writeFoldHash(score: FoldScore | null): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.hash = score ? `fold=${encodeScore(score)}` : "";
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, "", next);
}

export function foldHref(score: FoldScore): string {
  const url = new URL(window.location.href);
  url.hash = `fold=${encodeScore(score)}`;
  return url.toString();
}

export function readStoredFold(): FoldScore | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    return sanitizeScore(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeStoredFold(score: FoldScore): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(score));
  } catch {
    /* private mode */
  }
}
