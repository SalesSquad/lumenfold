import {
  hsl,
  makeGesture,
  mulberry32,
  strokeColor,
  symmetricPoints,
  type ColorMode,
  type GestureSpec,
  type Pt,
} from "@/lib/kaleid";
import type { FoldScore } from "@/lib/fold-score";

export type EngineParams = {
  segments: number;
  mode: ColorMode;
  frozen: boolean;
};

type BloomLayer = { pts: Pt[]; hue: number };

type Bloom = {
  layers: BloomLayer[];
  u: number;
  rate: number;
};

type EngineHooks = {
  onDraw: () => void;
};

const BACKDROP_INNER = "#1a1612";
const BACKDROP_MID = "#0c0b0e";
const BACKDROP_EDGE = "#050406";

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable");
  return ctx;
}

export type Engine = {
  intro: () => void;
  clear: () => void;
  randomize: () => void;
  play: (score: FoldScore) => void;
  exportImage: () => Promise<void>;
  destroy: () => void;
};

export function createEngine(
  view: HTMLCanvasElement,
  getParams: () => EngineParams,
  hooks: EngineHooks,
): Engine {
  const ink = document.createElement("canvas");
  const glow = document.createElement("canvas");
  const ictx = context2d(ink);
  const gctx = context2d(glow);
  const vctx = context2d(view);

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  let running = true;
  let lastTs = 0;
  let time = 0;
  let travel = 0;
  let hueShift = Math.random() * 360;
  let inkDirty = true;
  let drew = false;
  let fromUser = false;
  let width = 4;
  let activeId: number | null = null;
  let lastPt: Pt | null = null;
  let lastMoveTs = 0;
  let velocity: Pt = { x: 0, y: 0 };
  let momentum: { vx: number; vy: number; life: number } | null = null;
  let cursor: Pt | null = null;
  let cursorOn = false;
  let ghost = 0;
  let ghostPt: Pt = { x: 80, y: 24 };
  let guide = 0;
  let seenSegments = getParams().segments;
  let bloom: Bloom | null = null;
  let dpr = 1;

  function center() {
    return { cx: ink.width / 2, cy: ink.height * 0.46 };
  }

  function radiusLimit() {
    return Math.min(ink.width, ink.height) * 0.4;
  }

  function markDraw() {
    inkDirty = true;
    if (fromUser && !drew) {
      drew = true;
      hooks.onDraw();
    }
  }

  function resize() {
    const rect = view.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (ink.width === w && ink.height === h && view.width === w) return;
    const prev = document.createElement("canvas");
    prev.width = ink.width;
    prev.height = ink.height;
    const pctx = prev.getContext("2d");
    if (pctx && ink.width > 0) pctx.drawImage(ink, 0, 0);
    const oldCx = ink.width / 2;
    const oldCy = ink.height * 0.46;
    view.width = w;
    view.height = h;
    ink.width = w;
    ink.height = h;
    glow.width = Math.max(1, Math.floor(w / 2));
    glow.height = Math.max(1, Math.floor(h / 2));
    if (pctx && prev.width > 0) {
      const { cx, cy } = center();
      ictx.drawImage(prev, cx - oldCx, cy - oldCy);
    }
    width = 3.2 * dpr;
    inkDirty = true;
  }

  function rebuildGlow() {
    gctx.clearRect(0, 0, glow.width, glow.height);
    gctx.filter = "blur(10px)";
    gctx.drawImage(ink, 0, 0, glow.width, glow.height);
    gctx.filter = "none";
    inkDirty = false;
  }

  function colorAt(mode: ColorMode, radNorm: number) {
    return strokeColor(mode, hueShift, travel, radNorm, time);
  }

  function stampPolyline(points: Pt[], mode: ColorMode, lineWidth: number, radNorm: number) {
    if (points.length < 2 || lineWidth <= 0) return;
    const { segments } = getParams();
    const base = colorAt(mode, radNorm);
    const { cx, cy } = center();
    ictx.save();
    ictx.translate(cx, cy);
    ictx.lineCap = "round";
    ictx.lineJoin = "round";
    const step = (Math.PI * 2) / segments;

    const strokeAll = (alpha: number, lw: number, lighten: number) => {
      ictx.globalAlpha = alpha;
      ictx.lineWidth = lw;
      for (let i = 0; i < segments; i++) {
        const a = step * i;
        ictx.save();
        ictx.rotate(a);
        const hue =
          mode === "prism" ? base.h + (i / segments) * 360 : base.h;
        ictx.strokeStyle = hsl(hue, base.s, Math.min(84, base.l + lighten));
        trace(points);
        ictx.scale(1, -1);
        const hue2 =
          mode === "prism" ? base.h + ((i + 0.5) / segments) * 360 : base.h;
        ictx.strokeStyle = hsl(hue2, base.s, Math.min(84, base.l + lighten));
        trace(points);
        ictx.restore();
      }
    };

    strokeAll(0.12, lineWidth * 3.2, -6);
    strokeAll(0.5, lineWidth, 8);
    ictx.restore();
    ictx.globalAlpha = 1;
    markDraw();
  }

  function trace(points: Pt[]) {
    ictx.beginPath();
    ictx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ictx.lineTo(points[i].x, points[i].y);
    ictx.stroke();
  }

  function stampDot(pt: Pt, mode: ColorMode, lineWidth: number) {
    const { segments } = getParams();
    const radNorm = Math.min(1, Math.hypot(pt.x, pt.y) / Math.max(1, radiusLimit()));
    const base = colorAt(mode, radNorm);
    const copies = symmetricPoints(pt.x, pt.y, segments);
    const { cx, cy } = center();
    ictx.save();
    for (let i = 0; i < copies.length; i++) {
      const p = copies[i];
      const hue = mode === "prism" ? base.h + (i / copies.length) * 360 : base.h;
      ictx.beginPath();
      ictx.fillStyle = hsl(hue, base.s, Math.min(86, base.l + 6));
      ictx.globalAlpha = 0.9;
      ictx.arc(cx + p.x, cy + p.y, Math.max(dpr, lineWidth * 0.55), 0, Math.PI * 2);
      ictx.fill();
    }
    ictx.restore();
    ictx.globalAlpha = 1;
    markDraw();
  }

  function segmentBetween(a: Pt, b: Pt, mode: ColorMode, lineWidth: number) {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist < 0.4) return;
    const step = Math.max(lineWidth * 0.45, 2 * dpr);
    const n = Math.min(28, Math.max(1, Math.ceil(dist / step)));
    const pts: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    const mid = pts[Math.floor(pts.length / 2)];
    const radNorm = Math.min(1, Math.hypot(mid.x, mid.y) / Math.max(1, radiusLimit()));
    travel += dist;
    stampPolyline(pts, mode, lineWidth, radNorm);
  }

  function pointerFromEvent(e: PointerEvent): Pt {
    const rect = view.getBoundingClientRect();
    const scale = view.width / Math.max(1, rect.width);
    const { cx, cy } = center();
    return {
      x: (e.clientX - rect.left) * scale - cx,
      y: (e.clientY - rect.top) * scale - cy,
    };
  }

  function onDown(e: PointerEvent) {
    if (getParams().frozen) return;
    if (activeId !== null) return;
    e.preventDefault();
    activeId = e.pointerId;
    fromUser = true;
    view.setPointerCapture(e.pointerId);
    bloom = null;
    momentum = null;
    const p = pointerFromEvent(e);
    cursor = p;
    cursorOn = true;
    lastPt = p;
    lastMoveTs = performance.now();
    const pen = e.pointerType === "pen" && e.pressure > 0;
    const pressure = pen ? e.pressure : 1;
    stampDot(p, getParams().mode, width * pressure);
  }

  function onMove(e: PointerEvent) {
    const p = pointerFromEvent(e);
    cursor = p;
    cursorOn = true;
    if (activeId !== e.pointerId || getParams().frozen) return;
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastMoveTs) / 1000);
    lastMoveTs = now;
    if (!lastPt) {
      lastPt = p;
      return;
    }
    const dx = p.x - lastPt.x;
    const dy = p.y - lastPt.y;
    const dist = Math.hypot(dx, dy);
    velocity = { x: dx / dt, y: dy / dt };
    const speed = dist / dt;
    const target = Math.min(9 * dpr, Math.max(1.15 * dpr, (1.4 + 1400 / (speed + 180)) * dpr));
    const pen = e.pointerType === "pen" && e.pressure > 0;
    const pressure = pen ? 0.35 + e.pressure * 0.9 : 1;
    width += (target * pressure - width) * 0.35;
    segmentBetween(lastPt, p, getParams().mode, width);
    lastPt = p;
  }

  function endPointer(e: PointerEvent) {
    if (e.pointerId !== activeId) return;
    activeId = null;
    const speed = Math.hypot(velocity.x, velocity.y);
    if (!reduced && lastPt && speed > 40) {
      momentum = {
        vx: velocity.x,
        vy: velocity.y,
        life: 0.28,
      };
    } else {
      lastPt = null;
    }
  }

  function onUp(e: PointerEvent) {
    endPointer(e);
  }

  function onCancel(e: PointerEvent) {
    endPointer(e);
    momentum = null;
    lastPt = null;
  }

  function onLeave() {
    if (activeId === null) cursorOn = false;
  }

  function clearInk() {
    ictx.clearRect(0, 0, ink.width, ink.height);
    bloom = null;
    momentum = null;
    lastPt = null;
    travel = 0;
    inkDirty = true;
  }

  function gestureLayer(radius: number, rand: () => number, spec?: GestureSpec): BloomLayer {
    return {
      pts: makeGesture(radius, rand, spec),
      hue: spec?.hue ?? rand() * 360,
    };
  }

  function startBloom(rate: number, score?: FoldScore) {
    const R = radiusLimit();
    let layers: BloomLayer[];
    if (score) {
      layers = score.strokes.map((stroke, index) =>
        gestureLayer(R, mulberry32((index + 1) * 997), stroke),
      );
      hueShift = score.strokes[0]?.hue ?? hueShift;
    } else {
      const rand = mulberry32((Math.random() * 0xffffffff) >>> 0);
      const shift = rand() * 360;
      layers = [gestureLayer(R, rand), gestureLayer(R * (0.48 + rand() * 0.28), rand)];
      layers[0].hue = shift;
      layers[1].hue = (shift + 48) % 360;
      hueShift = shift;
    }
    clearInk();
    hueShift = layers[0]?.hue ?? hueShift;
    bloom = { layers, u: 0, rate };
  }

  function advanceBloom(dt: number) {
    if (!bloom || getParams().frozen) return;
    const from = bloom.u;
    const to = Math.min(1, from + bloom.rate * dt);
    bloom.u = to;
    const mode = getParams().mode;
    for (const layer of bloom.layers) {
      const i0 = Math.floor(from * (layer.pts.length - 1));
      const i1 = Math.max(i0 + 1, Math.ceil(to * (layer.pts.length - 1)));
      const slice = layer.pts.slice(i0, i1 + 1);
      if (slice.length < 2) continue;
      const midU = (from + to) / 2;
      const taper = Math.sin(Math.PI * midU);
      const lw = (1.1 + taper * 4.4) * dpr;
      const mid = slice[Math.floor(slice.length / 2)];
      const radNorm = Math.min(1, Math.hypot(mid.x, mid.y) / Math.max(1, radiusLimit()));
      const dist = Math.hypot(
        slice[slice.length - 1].x - slice[0].x,
        slice[slice.length - 1].y - slice[0].y,
      );
      travel += dist;
      hueShift = layer.hue;
      stampPolyline(slice, mode, lw, radNorm);
      if (Math.floor(from * 18) !== Math.floor(to * 18)) {
        stampDot(mid, mode, lw * 1.15);
      }
    }
    if (to >= 1) bloom = null;
  }

  function advanceMomentum(dt: number) {
    if (!momentum || !lastPt || getParams().frozen) return;
    momentum.life -= dt;
    const damp = Math.exp(-dt * 7.5);
    momentum.vx *= damp;
    momentum.vy *= damp;
    const next = {
      x: lastPt.x + momentum.vx * dt,
      y: lastPt.y + momentum.vy * dt,
    };
    const fade = Math.max(0, momentum.life / 0.28);
    segmentBetween(lastPt, next, getParams().mode, width * fade);
    lastPt = next;
    cursor = next;
    if (momentum.life <= 0) {
      momentum = null;
      lastPt = null;
    }
  }

  function paint(ctx: CanvasRenderingContext2D, w: number, h: number, interactive: boolean) {
    const { cx, cy } = center();
    const r = Math.hypot(w, h) * 0.62;
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    bg.addColorStop(0, BACKDROP_INNER);
    bg.addColorStop(0.55, BACKDROP_MID);
    bg.addColorStop(1, BACKDROP_EDGE);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (inkDirty) rebuildGlow();
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.drawImage(glow, 0, 0, w, h);
    ctx.restore();
    ctx.drawImage(ink, 0, 0);

    const { segments, frozen, mode } = getParams();
    if (!reduced) {
      ctx.save();
      ctx.globalCompositeOperation = "overlay";
      ctx.translate(cx, cy);
      ctx.rotate(time * 0.16);
      const sweep = ctx.createConicGradient(0, 0, 0);
      sweep.addColorStop(0, "rgba(228, 181, 106, 0)");
      sweep.addColorStop(0.18, "rgba(228, 181, 106, 0.18)");
      sweep.addColorStop(0.4, "rgba(94, 200, 181, 0)");
      sweep.addColorStop(0.68, "rgba(224, 120, 130, 0.14)");
      sweep.addColorStop(1, "rgba(228, 181, 106, 0)");
      ctx.fillStyle = sweep;
      ctx.fillRect(-w, -h, w * 2, h * 2);
      ctx.restore();
    }

    if (interactive && guide > 0.02) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(228, 181, 106, ${0.22 * guide})`;
      ctx.lineWidth = 1 * dpr;
      const arm = Math.max(w, h);
      for (let i = 0; i < segments; i++) {
        const a = (Math.PI * i) / segments;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * arm, Math.sin(a) * arm);
        ctx.stroke();
      }
      ctx.restore();
    }

    const showCursor = interactive && !frozen && (cursorOn && cursor ? cursor : ghost > 0.02 ? ghostPt : null);
    if (showCursor) {
      const alpha = cursorOn && cursor ? 0.95 : ghost;
      const base = colorAt(mode, 0.45);
      const copies = symmetricPoints(showCursor.x, showCursor.y, segments);
      ctx.save();
      for (let i = 0; i < copies.length; i++) {
        const p = copies[i];
        const hue = mode === "prism" ? base.h + (i / copies.length) * 360 : base.h;
        const grd = ctx.createRadialGradient(cx + p.x, cy + p.y, 0, cx + p.x, cy + p.y, 14 * dpr);
        grd.addColorStop(0, hsl(hue, base.s, 78));
        grd.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = 0.85 * alpha;
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(cx + p.x, cy + p.y, 14 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    const vig = ctx.createRadialGradient(cx, cy, r * 0.42, cx, cy, r * 1.05);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    ctx.beginPath();
    ctx.fillStyle = "#e4b56a";
    ctx.arc(cx, cy, 2.4 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = "#f4efe6";
    ctx.arc(cx, cy, 1.1 * dpr, 0, Math.PI * 2);
    ctx.fill();
  }

  function frame(ts: number) {
    if (!running) return;
    const dt = lastTs === 0 ? 0.016 : Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    const { frozen, segments } = getParams();
    if (!frozen) time += dt;
    if (segments !== seenSegments) {
      guide = 1;
      ghost = 1;
      ghostPt = { x: radiusLimit() * 0.55, y: radiusLimit() * 0.12 };
      seenSegments = segments;
    }
    guide *= Math.exp(-dt * 1.8);
    ghost *= Math.exp(-dt * 1.15);
    advanceMomentum(dt);
    advanceBloom(reduced ? 1 : dt);
    paint(vctx, view.width, view.height, true);
    raf = requestAnimationFrame(frame);
  }

  function onVisibility() {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      lastTs = 0;
      return;
    }
    if (running) raf = requestAnimationFrame(frame);
  }

  view.addEventListener("pointerdown", onDown, { passive: false });
  view.addEventListener("pointermove", onMove);
  view.addEventListener("pointerup", onUp);
  view.addEventListener("pointercancel", onCancel);
  view.addEventListener("pointerleave", onLeave);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", onVisibility);
  const observer = new ResizeObserver(() => resize());
  observer.observe(view);
  resize();
  raf = requestAnimationFrame(frame);

  return {
    intro() {
      startBloom(reduced ? 8 : 2.1);
      if (reduced) advanceBloom(1);
    },
    clear() {
      clearInk();
      drew = false;
    },
    randomize() {
      startBloom(reduced ? 8 : 0.62);
      if (reduced) advanceBloom(1);
    },
    play(score) {
      startBloom(reduced ? 8 : 0.5, score);
      if (reduced) advanceBloom(1);
    },
    async exportImage() {
      const out = document.createElement("canvas");
      out.width = view.width;
      out.height = view.height;
      const octx = out.getContext("2d");
      if (!octx) return;
      paint(octx, out.width, out.height, false);
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
      if (!blob) return;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const file = new File([blob], `lumenfold-${stamp}.png`, { type: "image/png" });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (nav.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "Lumenfold" });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      URL.revokeObjectURL(url);
    },
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
      observer.disconnect();
      view.removeEventListener("pointerdown", onDown);
      view.removeEventListener("pointermove", onMove);
      view.removeEventListener("pointerup", onUp);
      view.removeEventListener("pointercancel", onCancel);
      view.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
