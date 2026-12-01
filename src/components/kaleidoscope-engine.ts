import {
  generateGeometry,
  generateGeometryJS,
  foldPoints,
  resampleStroke,
  quantizeStroke,
} from "../lib/core/geometry.ts";
import { hsl, strokeColor, type Pt } from "../lib/kaleid.ts";
import type { LumenfoldScene, VectorMark } from "../lib/scene";

const ctx = (c: HTMLCanvasElement) => c.getContext("2d")!;

export type ArtMetrics = { cx: number; cy: number; radius: number };

/** Keep generated art inside the calm field between the title and instrument dock. */
export function artMetrics(width: number, height: number): ArtMetrics {
  const portrait = height > width * 1.15;
  const radius = Math.max(
    1,
    Math.min(width * (portrait ? 0.44 : 0.42), height * (portrait ? 0.31 : 0.34)),
  );
  return { cx: width / 2, cy: height * (portrait ? 0.48 : 0.52), radius };
}
function ink(scene: LumenfoldScene, hue: number, travel = 0) {
  const c = strokeColor(scene.presentation.mode, hue, travel, 0.5, 0);
  return hsl(c.h, c.s, c.l);
}
function paths(c: CanvasRenderingContext2D, lines: Pt[][], radius: number) {
  c.beginPath();
  for (const points of lines)
    points.forEach((p, i) =>
      i ? c.lineTo(p.x * radius, p.y * radius) : c.moveTo(p.x * radius, p.y * radius),
    );
  c.stroke();
}
function mark(c: CanvasRenderingContext2D, scene: LumenfoldScene, m: VectorMark, r: number) {
  c.save();
  c.strokeStyle = ink(scene, m.hue);
  c.fillStyle = c.strokeStyle;
  c.globalAlpha = m.opacity;
  c.lineWidth = m.width * r;
  c.lineCap = "round";
  c.lineJoin = "round";
  const primitives =
    m.topology === "dots"
      ? m.points.map((p) => [p])
      : m.topology === "segments"
        ? Array.from({ length: Math.floor(m.points.length / 2) }, (_, i) =>
            m.points.slice(i * 2, i * 2 + 2),
          )
        : [m.points];
  const lines = primitives.flatMap((points) => foldPoints(points, m.segments));
  if (m.topology === "dots" || m.points.length === 1)
    for (const line of lines) {
      c.beginPath();
      c.arc(line[0].x * r, line[0].y * r, c.lineWidth / 2, 0, Math.PI * 2);
      c.fill();
    }
  else paths(c, lines, r);
  c.restore();
}
/** Raster output is disposable: every render and export is reconstructed from the scene. */
export async function renderScene(
  canvas: HTMLCanvasElement,
  scene: LumenfoldScene,
  immediate = false,
): Promise<"wasm" | "js"> {
  const c = ctx(canvas),
    w = canvas.width,
    h = canvas.height,
    { cx, cy, radius: r } = artMetrics(w, h);
  const geometry = await Promise.all(
    scene.layers.map((l) =>
      immediate
        ? generateGeometryJS(l.spec, 1, scene.presentation.segments)
        : generateGeometry(l.spec, 1, scene.presentation.segments),
    ),
  );
  c.fillStyle = scene.presentation.background;
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(cx, cy);
  c.globalCompositeOperation = "screen";
  scene.layers.forEach((layer, i) => {
    if (!layer.visible) return;
    const g = geometry[i],
      family = layer.spec.weave;
    c.save();
    c.strokeStyle = ink(scene, layer.spec.hue);
    c.fillStyle = c.strokeStyle;
    c.globalAlpha = layer.opacity * (family === "lace" ? 0.55 : family === "seed" ? 0.7 : 0.7);
    c.lineWidth = r * (family === "ribbon" ? 0.004 : 0.0028);
    c.lineJoin = "round";
    if (family === "ribbon") {
      c.shadowColor = c.strokeStyle as string;
      c.shadowBlur = r * 0.018 * scene.presentation.glow;
    }
    if (g.dust) {
      for (const line of g.paths)
        for (const p of line) {
          c.beginPath();
          c.arc(p.x * r, p.y * r, r * (family === "seed" ? 0.0035 : 0.0021), 0, Math.PI * 2);
          c.fill();
        }
    } else if (family === "pendulum") {
      for (const line of g.paths)
        for (let j = 1; j < line.length; j += 24) {
          c.globalAlpha = layer.opacity * (0.08 + 0.5 * (1 - j / line.length));
          paths(c, [line.slice(j - 1, j + 24)], r);
        }
    } else {
      paths(c, g.paths, r);
      if (family === "petal" || family === "spiro")
        for (const scale of [0.76, 0.53]) {
          c.save();
          c.scale(scale, scale);
          c.globalAlpha *= 0.7;
          paths(c, g.paths, r);
          c.restore();
        }
    }
    c.restore();
  });
  scene.marks.forEach((m) => mark(c, scene, m, r));
  c.restore();
  return geometry.some((g) => g.backend === "js") ? "js" : "wasm";
}
export function createEngine(
  canvas: HTMLCanvasElement,
  onMark: (mark: VectorMark) => void,
  onBackend: (value: string) => void,
  onDraw: () => void,
) {
  let scene: LumenfoldScene,
    cache = document.createElement("canvas"),
    generation = 0,
    destroyed = false;
  let active: VectorMark | null = null,
    pointer: number | null = null,
    pressures: number[] = [];
  let frame = 0;
  const paint = () => {
    const c = ctx(canvas);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(cache, 0, 0);
    if (active && scene) {
      c.save();
      const { cx, cy, radius } = artMetrics(canvas.width, canvas.height);
      c.translate(cx, cy);
      mark(c, scene, active, radius);
      c.restore();
    }
  };
  const rebuild = async () => {
    if (!scene) return;
    const token = ++generation,
      next = document.createElement("canvas");
    next.width = canvas.width;
    next.height = canvas.height;
    // Show deterministic geometry immediately while the lazy WASM module initializes.
    await renderScene(next, scene, true);
    if (destroyed || token !== generation) return;
    cache = next;
    paint();
    canvas.dataset.renderState = "ready";
    const upgraded = document.createElement("canvas");
    upgraded.width = next.width;
    upgraded.height = next.height;
    const backend = await renderScene(upgraded, scene);
    if (destroyed || token !== generation) return;
    cache = upgraded;
    onBackend(backend === "wasm" ? "Rust/WASM" : "JS fallback");
    paint();
  };
  const resize = () => {
    const box = canvas.getBoundingClientRect(),
      dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    void rebuild();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  const sample = (e: PointerEvent) => {
    if (!active) return;
    const b = canvas.getBoundingClientRect(),
      { cx, cy, radius: r } = artMetrics(b.width, b.height);
    if (active.points.length < 4096)
      active.points.push({
        x: Math.max(-2, Math.min(2, (e.clientX - b.left - cx) / r)),
        y: Math.max(-2, Math.min(2, (e.clientY - b.top - cy) / r)),
      });
    if (pressures.length < 4096) pressures.push(e.pressure || 0.5);
    active.width = 0.003 + (0.012 * pressures.reduce((a, b) => a + b, 0)) / pressures.length;
  };
  const down = (e: PointerEvent) => {
    if (pointer !== null || !scene || e.button !== 0) return;
    pointer = e.pointerId;
    try {
      canvas.setPointerCapture(pointer);
    } catch {
      /* The pointer may already have ended; the sampled mark remains valid. */
    }
    pressures = [];
    active = {
      id: `mark-${crypto.randomUUID()}`,
      points: [],
      segments: scene.presentation.segments,
      hue: 38,
      width: 0.008,
      opacity: 0.85,
    };
    sample(e);
    paint();
    onDraw();
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) sample(p);
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointer || !active) return;
    sample(e);
    const m = active;
    active = null;
    pointer = null;
    onMark(finishMark(m));
  };
  const cancel = () => {
    active = null;
    pointer = null;
    paint();
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  return {
    setScene(s: LumenfoldScene) {
      scene = s;
      void rebuild();
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      generation++;
      observer.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", cancel);
    },
    async export(s: LumenfoldScene, caption = false) {
      const output = document.createElement("canvas");
      output.width = output.height = 2048;
      await renderScene(output, s);
      if (caption) {
        const c = ctx(output);
        c.fillStyle = "#e4b56a";
        c.font = "56px Georgia";
        c.fillText(s.title, 100, 1880, 1848);
        c.font = "28px sans-serif";
        c.fillText(s.line, 100, 1940, 1848);
        if (s.source) {
          c.font = "22px sans-serif";
          c.fillText(
            `${s.source.kind} · ${s.source.provider} ${s.source.model} · ${s.source.inputDigest} · ${s.source.method} v${s.source.version}`,
            100,
            1990,
            1848,
          );
        }
      }
      return new Promise<Blob>((resolve, reject) =>
        output.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Image export failed"))),
          "image/png",
        ),
      );
    },
  };
}
/** Quantized normalized points are the only committed drawing data. */
export function finishMark(mark: VectorMark): VectorMark {
  return {
    ...mark,
    points: quantizeStroke(
      resampleStroke(mark.points.slice(0, 4096), Math.min(512, Math.max(1, mark.points.length))),
    ),
  };
}
export type Engine = ReturnType<typeof createEngine>;
