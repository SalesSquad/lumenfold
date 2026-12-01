import { useEffect, useRef, useState, type FormEvent } from "react";
import { Download, Eraser, Snowflake, Shuffle } from "lucide-react";
import {
  MODES,
  SEGMENT_MAX,
  SEGMENT_MIN,
  clampSegments,
  isColorMode,
  type ColorMode,
} from "@/lib/kaleid";
import { createEngine, type Engine, type EngineParams } from "@/components/kaleidoscope-engine";
import { foldWithGrok } from "@/lib/fold.functions";

const STORAGE_KEY = "lumenfold.v1";

function loadSettings(): Pick<EngineParams, "segments" | "mode"> {
  const fallback = { segments: 6, mode: "spectrum" as ColorMode };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { segments?: unknown; mode?: unknown };
    return {
      segments:
        typeof parsed.segments === "number" ? clampSegments(parsed.segments) : fallback.segments,
      mode: isColorMode(parsed.mode) ? parsed.mode : fallback.mode,
    };
  } catch {
    return fallback;
  }
}

export function KaleidoscopeStage() {
  const viewRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const paramsRef = useRef<EngineParams>({ segments: 6, mode: "spectrum", frozen: false });
  const [segments, setSegments] = useState(6);
  const [mode, setMode] = useState<ColorMode>("spectrum");
  const [frozen, setFrozen] = useState(false);
  const [hint, setHint] = useState(true);
  const [ready, setReady] = useState(false);
  const [wish, setWish] = useState("");
  const [folding, setFolding] = useState(false);
  const [foldError, setFoldError] = useState("");
  const [caption, setCaption] = useState<{ title: string; line: string } | null>(null);

  paramsRef.current = { segments, mode, frozen };

  useEffect(() => {
    const canvas = viewRef.current;
    if (!canvas) return;
    const loaded = loadSettings();
    paramsRef.current = { segments: loaded.segments, mode: loaded.mode, frozen: false };
    setSegments(loaded.segments);
    setMode(loaded.mode);
    const engine = createEngine(canvas, () => paramsRef.current, {
      onDraw: () => setHint(false),
    });
    engineRef.current = engine;
    engine.intro();
    setReady(true);
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ segments, mode }));
  }, [segments, mode, ready]);

  function onRandomize() {
    const nextSegments = clampSegments(SEGMENT_MIN + Math.floor(Math.random() * (SEGMENT_MAX - SEGMENT_MIN + 1)));
    const nextMode = MODES[Math.floor(Math.random() * MODES.length)].id;
    paramsRef.current = { segments: nextSegments, mode: nextMode, frozen: false };
    setSegments(nextSegments);
    setMode(nextMode);
    setFrozen(false);
    setHint(false);
    engineRef.current?.randomize();
  }

  async function onFold(event: FormEvent) {
    event.preventDefault();
    const prompt = wish.trim();
    if (!prompt || folding) return;
    setFolding(true);
    setFoldError("");
    try {
      const result = await foldWithGrok({ data: { prompt } });
      if (!result.ok) {
        setFoldError(result.error);
        return;
      }
      paramsRef.current = {
        segments: result.score.segments,
        mode: result.score.mode,
        frozen: false,
      };
      setSegments(result.score.segments);
      setMode(result.score.mode);
      setFrozen(false);
      setHint(false);
      setCaption({ title: result.score.title, line: result.score.line });
      engineRef.current?.play(result.score);
    } catch {
      setFoldError("Grok couldn't fold that. Try again.");
    } finally {
      setFolding(false);
    }
  }

  return (
    <main className="relative h-dvh w-full select-none overflow-hidden bg-bg text-fg">
      <canvas
        ref={viewRef}
        className="absolute inset-0 h-full w-full touch-none"
        aria-label="Kaleidoscope canvas. Draw with a pointer or finger."
      />

      <header className="stage-safe-top pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between px-5">
        <div>
          <h1 className="font-display text-3xl leading-none tracking-tight text-fg">Lumenfold</h1>
          {caption ? (
            <p className="mt-2 max-w-sm">
              <span className="font-display text-xl leading-tight text-gold">{caption.title}</span>
              <span className="mt-0.5 block text-sm text-muted">{caption.line}</span>
            </p>
          ) : (
            <p
              aria-hidden={!hint}
              className={`mt-1 max-w-xs text-sm text-muted transition-opacity duration-500 ${hint ? "" : "opacity-0"}`}
            >
              Draw anywhere. Motion mirrors around the center.
            </p>
          )}
        </div>
      </header>

      <div className="dock-safe pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-3">
        <section
          className="dock-motion pointer-events-auto w-full max-w-xl rounded-dock border border-line bg-ink/90 p-3 shadow-dock backdrop-blur-xl"
          aria-label="Kaleidoscope controls"
        >
          <form onSubmit={(event) => void onFold(event)} className="mb-2 flex gap-1.5 px-1">
            <input
              value={wish}
              onChange={(event) => setWish(event.target.value)}
              maxLength={160}
              placeholder="Ask Grok — a cathedral of frost"
              aria-label="Describe a pattern for Grok"
              className="h-11 min-w-0 flex-1 select-text rounded-full border border-line bg-fg/5 px-4 text-sm text-fg outline-none placeholder:text-muted"
            />
            <button
              type="submit"
              disabled={folding || wish.trim().length === 0}
              className="h-11 shrink-0 rounded-full bg-gold px-4 text-sm font-medium text-gold-ink transition-opacity duration-200 disabled:opacity-50"
            >
              {folding ? "Folding" : "Fold"}
            </button>
          </form>
          {foldError ? <p className="px-2 pb-2 text-xs text-muted">{foldError}</p> : null}
          <div className="flex items-center gap-3 px-1">
            <label htmlFor="segments" className="shrink-0 text-sm text-muted">
              Segments
            </label>
            <input
              id="segments"
              className="fold-range"
              type="range"
              min={SEGMENT_MIN}
              max={SEGMENT_MAX}
              step={1}
              value={segments}
              aria-valuemin={SEGMENT_MIN}
              aria-valuemax={SEGMENT_MAX}
              aria-valuenow={segments}
              aria-valuetext={`${segments}-fold mirrored`}
              onChange={(event) => setSegments(clampSegments(Number(event.target.value)))}
            />
            <span className="w-8 shrink-0 text-right font-display text-2xl leading-none text-gold tabular-nums">
              {segments}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Color mode"
            className="no-scrollbar mt-1 flex gap-1.5 overflow-x-auto px-1 pb-1"
          >
            {MODES.map((item) => {
              const selected = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setMode(item.id)}
                  className={
                    "flex h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm transition-colors duration-200 " +
                    (selected
                      ? "bg-gold text-gold-ink"
                      : "bg-fg/5 text-fg hover:bg-fg/10")
                  }
                >
                  <span className={`swatch swatch-${item.id}`} aria-hidden />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mt-1 grid grid-cols-4 gap-1.5">
            <button
              type="button"
              aria-pressed={frozen}
              onClick={() => setFrozen((value) => !value)}
              className={
                "flex h-12 flex-col items-center justify-center gap-0.5 rounded-2xl text-xs transition-colors duration-200 " +
                (frozen ? "bg-gold text-gold-ink" : "bg-fg/5 text-fg hover:bg-fg/10")
              }
            >
              <Snowflake className="size-4" aria-hidden />
              {frozen ? "Frozen" : "Freeze"}
            </button>
            <button
              type="button"
              onClick={onRandomize}
              className="flex h-12 flex-col items-center justify-center gap-0.5 rounded-2xl bg-fg/5 text-xs text-fg transition-colors duration-200 hover:bg-fg/10"
            >
              <Shuffle className="size-4" aria-hidden />
              Random
            </button>
            <button
              type="button"
              onClick={() => void engineRef.current?.exportImage()}
              className="flex h-12 flex-col items-center justify-center gap-0.5 rounded-2xl bg-fg/5 text-xs text-fg transition-colors duration-200 hover:bg-fg/10"
            >
              <Download className="size-4" aria-hidden />
              Export
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.clear()}
              className="flex h-12 flex-col items-center justify-center gap-0.5 rounded-2xl bg-fg/5 text-xs text-fg transition-colors duration-200 hover:bg-fg/10"
            >
              <Eraser className="size-4" aria-hidden />
              Clear
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
