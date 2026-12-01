import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eraser, Gift, Moon, Shuffle, Snowflake, Undo2 } from "lucide-react";
import {
  MODES,
  SEGMENT_MAX,
  SEGMENT_MIN,
  WEAVES,
  clampSegments,
  isColorMode,
  mulberry32,
  type ColorMode,
  type Weave,
} from "@/lib/kaleid";
import { createEngine, type Engine, type EngineParams } from "@/components/kaleidoscope-engine";
import { foldWithGrok } from "@/lib/fold.functions";
import {
  encodeScore,
  foldHref,
  readFoldHash,
  readStoredFold,
  sproutScore,
  writeFoldHash,
  writeStoredFold,
  type FoldScore,
} from "@/lib/fold-score";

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

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
}

export function KaleidoscopeStage() {
  const viewRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const scoreRef = useRef<FoldScore | null>(null);
  const paramsRef = useRef<EngineParams>({ segments: 6, mode: "spectrum", frozen: false });
  const [segments, setSegments] = useState(6);
  const [mode, setMode] = useState<ColorMode>("spectrum");
  const [weave, setWeave] = useState<Weave>("ribbon");
  const [frozen, setFrozen] = useState(false);
  const [hint, setHint] = useState(true);
  const [ready, setReady] = useState(false);
  const [wish, setWish] = useState("");
  const [folding, setFolding] = useState(false);
  const [foldKind, setFoldKind] = useState<"new" | "revise">("new");
  const [foldError, setFoldError] = useState("");
  const [score, setScore] = useState<FoldScore | null>(null);
  const [saved, setSaved] = useState<FoldScore | null>(null);
  const [undos, setUndos] = useState(0);
  const [resting, setResting] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [giftNote, setGiftNote] = useState("");

  paramsRef.current = { segments, mode, frozen };

  function rememberScore(next: FoldScore | null) {
    scoreRef.current = next;
    setScore(next);
  }

  function adopt(next: FoldScore) {
    rememberScore(next);
    paramsRef.current = { segments: next.segments, mode: next.mode, frozen: false };
    setSegments(next.segments);
    setMode(next.mode);
    setFrozen(false);
    setHint(false);
    setSaved(next);
    setWeave(next.strokes[0]?.weave ?? "ribbon");
    setWish("");
    setGiftOpen(false);
    setFoldError("");
    writeFoldHash(next);
    writeStoredFold(next);
    engineRef.current?.play(next);
  }

  useEffect(() => {
    const canvas = viewRef.current;
    if (!canvas) return;
    const loaded = loadSettings();
    paramsRef.current = { segments: loaded.segments, mode: loaded.mode, frozen: false };
    setSegments(loaded.segments);
    setMode(loaded.mode);
    const engine = createEngine(canvas, () => paramsRef.current, {
      onDraw: () => setHint(false),
      onHistory: (count) => setUndos(count),
      onRestore: (next) => {
        const prev = scoreRef.current;
        scoreRef.current = next;
        setScore(next);
        setWeave(next?.strokes[0]?.weave ?? "ribbon");
        const same = Boolean(prev && next && encodeScore(prev) === encodeScore(next));
        if (next && !same) {
          paramsRef.current = {
            segments: next.segments,
            mode: next.mode,
            frozen: false,
          };
          setSegments(next.segments);
          setMode(next.mode);
          setFrozen(false);
          writeFoldHash(next);
        } else if (!next) {
          writeFoldHash(null);
        }
      },
    });
    engineRef.current = engine;
    const fromLink = readFoldHash();
    const stored = readStoredFold();
    if (fromLink) {
      scoreRef.current = fromLink;
      paramsRef.current = { segments: fromLink.segments, mode: fromLink.mode, frozen: false };
      setSegments(fromLink.segments);
      setMode(fromLink.mode);
      setScore(fromLink);
      setSaved(fromLink);
      setWeave(fromLink.strokes[0]?.weave ?? "ribbon");
      setHint(false);
      writeStoredFold(fromLink);
      engine.play(fromLink);
    } else {
      if (stored) setSaved(stored);
      engine.intro();
    }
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

  useEffect(() => {
    engineRef.current?.setResting(resting);
  }, [resting]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !typing) {
        event.preventDefault();
        engineRef.current?.undo();
      }
      if (event.key === "Escape") {
        setGiftOpen(false);
        setResting(false);
        engineRef.current?.setResting(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);

  function onRandomize() {
    const nextWeave = WEAVES[Math.floor(Math.random() * WEAVES.length)].id;
    const nextSegments = clampSegments(
      SEGMENT_MIN + Math.floor(Math.random() * (SEGMENT_MAX - SEGMENT_MIN + 1)),
    );
    const nextMode = MODES[Math.floor(Math.random() * MODES.length)].id;
    const rand = mulberry32((Math.random() * 0xffffffff) >>> 0);
    setHint(false);
    adopt(sproutScore(nextWeave, nextSegments, nextMode, rand));
  }

  function onWeave(next: Weave) {
    const rand = mulberry32((Math.random() * 0xffffffff) >>> 0);
    setHint(false);
    adopt(sproutScore(next, segments, mode, rand));
  }

  function onClear() {
    rememberScore(null);
    writeFoldHash(null);
    engineRef.current?.clear();
  }

  async function compose(event: FormEvent | null, revise: boolean) {
    event?.preventDefault();
    const prompt = wish.trim();
    if (!prompt || folding) return;
    setFolding(true);
    setFoldKind(revise ? "revise" : "new");
    setFoldError("");
    try {
      const result = await foldWithGrok({
        data: {
          prompt,
          current: revise && score ? { ...score, segments, mode } : null,
        },
      });
      if (!result.ok) {
        setFoldError(result.error);
        return;
      }
      adopt(result.score);
    } catch {
      setFoldError("Grok couldn't fold that. Try again.");
    } finally {
      setFolding(false);
    }
  }

  function enterRest() {
    setGiftOpen(false);
    setResting(true);
  }

  async function onSend() {
    if (sending) return;
    setSending(true);
    setGiftNote("");
    try {
      const title = score?.title ?? "Lumenfold";
      const line = score?.line ?? "A fold from Lumenfold";
      const file = await engineRef.current?.renderFile(
        score ? { title: score.title, line: score.line } : null,
      );
      const href = score ? foldHref(score) : "";
      const text = href ? `${line}\n\n${href}` : line;
      const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
      const withFile: ShareData = file ? { title, text, files: [file] } : { title, text };
      try {
        if (nav.share) {
          const fileOk = !file || !nav.canShare || nav.canShare({ files: [file] });
          await nav.share(fileOk ? withFile : { title, text });
          if (file && !fileOk) download(file);
          return;
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
      if (href) {
        try {
          await navigator.clipboard.writeText(`${title}\n${text}`);
          setCopied(true);
        } catch {
          setGiftNote("Couldn't copy the link.");
        }
      }
      if (file) download(file);
    } finally {
      setSending(false);
    }
  }

  async function onCopyLink() {
    if (!score) return;
    try {
      await navigator.clipboard.writeText(foldHref(score));
      setCopied(true);
      setGiftNote("");
    } catch {
      setGiftNote("Couldn't copy the link.");
    }
  }

  async function onSavePicture() {
    const file = await engineRef.current?.renderFile(null);
    if (file) download(file);
  }

  const busyLabel = foldKind === "revise" ? "Revising" : "Folding";
  const actionLabel = folding ? busyLabel : score ? "Revise" : "Fold";

  return (
    <main className="relative h-dvh w-full select-none overflow-hidden bg-bg text-fg">
      <canvas
        ref={viewRef}
        className="absolute inset-0 h-full w-full touch-none"
        aria-label="Kaleidoscope canvas. Draw with a pointer or finger."
        onPointerDown={() => {
          if (resting) setResting(false);
        }}
      />

      <header
        className={`chrome-fade stage-safe-top pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 px-5 ${resting ? "opacity-0" : ""}`}
      >
        <div className="min-w-0">
          <h1 className="font-display text-3xl leading-none tracking-tight text-fg">Lumenfold</h1>
          {score ? (
            <p className="mt-2 max-w-sm">
              <span className="font-display text-xl leading-tight text-gold">{score.title}</span>
              <span className="mt-0.5 block text-sm text-muted">{score.line}</span>
            </p>
          ) : saved ? (
            <button
              type="button"
              onClick={() => adopt(saved)}
              className="pointer-events-auto mt-3 block max-w-xs text-left"
            >
              <span className="text-[0.68rem] font-medium tracking-[0.16em] text-muted uppercase">
                Still here
              </span>
              <span className="mt-1 block font-display text-xl leading-tight text-gold">
                {saved.title}
              </span>
            </button>
          ) : (
            <p
              aria-hidden={!hint}
              className={`mt-1 max-w-xs text-sm text-muted transition-opacity duration-500 ${hint ? "" : "opacity-0"}`}
            >
              Draw anywhere. Motion mirrors around the center.
            </p>
          )}
        </div>
        <div
          inert={resting ? true : undefined}
          className={`flex shrink-0 gap-1.5 ${resting ? "pointer-events-none" : "pointer-events-auto"}`}
        >
          <button
            type="button"
            onClick={enterRest}
            className="flex h-10 items-center gap-1.5 rounded-full border border-line bg-ink/60 px-3 text-sm text-fg backdrop-blur-md transition-colors hover:bg-ink"
          >
            <Moon className="size-3.5" aria-hidden />
            Rest
          </button>
          <button
            type="button"
            onClick={() => {
              setGiftNote("");
              setGiftOpen(true);
            }}
            className="flex h-10 items-center gap-1.5 rounded-full border border-line bg-ink/60 px-3 text-sm text-fg backdrop-blur-md transition-colors hover:bg-ink"
          >
            <Gift className="size-3.5" aria-hidden />
            Gift
          </button>
        </div>
      </header>

      {resting ? (
        <div className="dock-safe pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3">
          <button
            type="button"
            onClick={() => setResting(false)}
            className="wake-settle pointer-events-auto h-11 rounded-full border border-line bg-ink/75 px-5 text-sm text-gold backdrop-blur-md"
          >
            Wake
          </button>
        </div>
      ) : null}

      <div className="dock-safe pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-3">
        <section
          aria-label={giftOpen ? "Gift this fold" : "Kaleidoscope controls"}
          aria-hidden={resting}
          inert={resting ? true : undefined}
          className={`dock-motion w-full max-w-xl rounded-dock border border-line bg-ink/90 p-3 shadow-dock backdrop-blur-xl ${resting ? "pointer-events-none translate-y-3 opacity-0" : "pointer-events-auto"}`}
        >
          {giftOpen ? (
            <div>
              <div className="flex items-start justify-between gap-3 px-1">
                <div className="min-w-0">
                  <p className="font-display text-[1.65rem] leading-none text-gold">
                    {score?.title ?? "This frame"}
                  </p>
                  <p className="mt-2 select-text text-sm leading-snug text-fg">
                    {score?.line ??
                      "Fold a sentence with Grok if you want the picture to carry a line."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setGiftOpen(false)}
                  className="h-11 shrink-0 rounded-full px-3 text-sm text-muted transition-colors hover:text-fg"
                >
                  Close
                </button>
              </div>
              <p className="mt-3 px-1 text-xs leading-relaxed text-muted">
                {score
                  ? "Send the picture and the sentence. The link opens this same fold."
                  : "Save or send the picture. A folded sentence can travel with it."}
              </p>
              <button
                type="button"
                onClick={() => void onSend()}
                disabled={sending}
                className="mt-3 h-11 w-full rounded-full bg-gold text-sm font-medium text-gold-ink transition-opacity disabled:opacity-50"
              >
                {sending ? "Sending" : "Send"}
              </button>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void onCopyLink()}
                  disabled={!score}
                  className="h-11 rounded-full bg-fg/5 text-sm text-fg transition-colors hover:bg-fg/10 disabled:opacity-40"
                >
                  {copied ? "Copied" : "Copy link"}
                </button>
                <button
                  type="button"
                  onClick={() => void onSavePicture()}
                  className="h-11 rounded-full bg-fg/5 text-sm text-fg transition-colors hover:bg-fg/10"
                >
                  Save picture
                </button>
              </div>
              <p aria-live="polite" className="mt-2 min-h-4 px-1 text-xs text-muted">
                {giftNote}
              </p>
            </div>
          ) : (
            <>
              <form onSubmit={(event) => void compose(event, Boolean(score))} className="mb-2 flex gap-1.5 px-1">
                <input
                  value={wish}
                  onChange={(event) => setWish(event.target.value)}
                  maxLength={160}
                  placeholder={score ? "Colder, fewer petals, add gold" : "Ask Grok — a cathedral of frost"}
                  aria-label={score ? "Revise this fold" : "Describe a pattern for Grok"}
                  className="h-11 min-w-0 flex-1 select-text rounded-full border border-line bg-fg/5 px-4 text-sm text-fg outline-none placeholder:text-muted"
                />
                <button
                  type="submit"
                  disabled={folding || wish.trim().length === 0}
                  className="h-11 shrink-0 rounded-full bg-gold px-4 text-sm font-medium text-gold-ink transition-opacity duration-200 disabled:opacity-50"
                >
                  {actionLabel}
                </button>
              </form>
              {score && wish.trim() ? (
                <button
                  type="button"
                  onClick={() => void compose(null, false)}
                  disabled={folding}
                  className="mb-2 px-2 text-left text-xs text-muted transition-colors hover:text-fg disabled:opacity-50"
                >
                  Begin a new fold from this note
                </button>
              ) : null}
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
                        (selected ? "bg-gold text-gold-ink" : "bg-fg/5 text-fg hover:bg-fg/10")
                      }
                    >
                      <span className={`swatch swatch-${item.id}`} aria-hidden />
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-1 flex items-center gap-2 px-1">
                <span id="pattern-label" className="shrink-0 text-sm text-muted">
                  Pattern
                </span>
                <div
                  role="radiogroup"
                  aria-labelledby="pattern-label"
                  className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1"
                >
                  {WEAVES.map((item) => {
                    const selected = weave === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onWeave(item.id)}
                        className={
                          "h-10 shrink-0 rounded-full px-3 text-sm transition-colors duration-200 " +
                          (selected ? "bg-gold text-gold-ink" : "bg-fg/5 text-fg hover:bg-fg/10")
                        }
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-1 grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => engineRef.current?.undo()}
                  disabled={undos === 0}
                  aria-keyshortcuts="Control+Z"
                  className="flex h-12 flex-col items-center justify-center gap-0.5 rounded-2xl bg-fg/5 text-xs text-fg transition-colors duration-200 hover:bg-fg/10 disabled:opacity-40"
                >
                  <Undo2 className="size-4" aria-hidden />
                  Undo
                </button>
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
                  onClick={onClear}
                  className="flex h-12 flex-col items-center justify-center gap-0.5 rounded-2xl bg-fg/5 text-xs text-fg transition-colors duration-200 hover:bg-fg/10"
                >
                  <Eraser className="size-4" aria-hidden />
                  Clear
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
