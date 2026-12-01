import { BioGenesisPanel } from "./biogenesis-panel";
import { useEffect, useRef, useState } from "react";
import { createEngine, type Engine } from "./kaleidoscope-engine";
import { MODES, WEAVES, mulberry32, type Weave } from "../lib/kaleid";
import { sproutScore, type FoldScore } from "../lib/fold-score";
import {
  cloneScene,
  sceneFromScore,
  readCurrentScene,
  writeCurrentScene,
  encodeScene,
  decodeScene,
  readShelf,
  saveToShelf,
  openSharedScene,
  type LumenfoldScene,
} from "../lib/scene";
import { foldWithGrok } from "../lib/fold.functions";
const initial = () => sceneFromScore(sproutScore("ribbon", 6, "jewel", mulberry32(42)));
type Panel =
  "pattern" | "palette" | "symmetry" | "ask" | "shelf" | "gift" | "more" | "biogenesis" | null;
export function KaleidoscopeStage() {
  const [scene, setScene] = useState(initial),
    current = useRef(scene),
    canvas = useRef<HTMLCanvasElement>(null),
    engine = useRef<Engine | null>(null);
  const past = useRef<LumenfoldScene[]>([]),
    future = useRef<LumenfoldScene[]>([]);
  const [panel, setPanel] = useState<Panel>(null),
    [collapsed, collapse] = useState(false),
    [rest, setRest] = useState(false),
    [backend, setBackend] = useState("Loading geometry"),
    [notice, setNotice] = useState(""),
    [shelf, setShelf] = useState<LumenfoldScene[]>([]),
    [prompt, setPrompt] = useState(""),
    [busy, setBusy] = useState(false);
  const aiGeneration = useRef(0);
  const apply = (s: LumenfoldScene) => {
    aiGeneration.current++;
    current.current = cloneScene(s);
    setScene(current.current);
    // Keep an opened link in sync so reload never restores an older shared fold.
    if (/^#(?:scene|fold)=/.test(location.hash)) {
      try {
        history.replaceState(null, "", `#scene=${encodeScene(current.current)}`);
      } catch {
        setNotice("This fold is too large for a link. Save it to your shelf.");
      }
    }

    if (!writeCurrentScene(current.current))
      setNotice("Storage unavailable. Gift a link to keep this fold.");
  };
  const commit = (s: LumenfoldScene) => {
    past.current = [...past.current.slice(-63), cloneScene(current.current)];
    future.current = [];
    apply(s);
  };
  const undo = (redo = false) => {
    const from = redo ? future : past,
      to = redo ? past : future;
    const s = from.current.pop();
    if (s) {
      to.current.push(cloneScene(current.current));
      apply(s);
    }
  };
  const edit = (fn: (s: LumenfoldScene) => void) => {
    const s = cloneScene(current.current);
    fn(s);
    commit(s);
  };
  useEffect(() => {
    const load = () => {
      const params = new URLSearchParams(location.hash.slice(1)),
        token = params.get("scene") || params.get("fold");
      if (token) {
        if (decodeScene(token)) {
          const s = openSharedScene(token);
          if (s) commit(s);
        } else setNotice("This fold link could not be opened.");
      }
    };
    const stored = readCurrentScene();
    if (stored && !/^#(?:scene|fold)=/.test(location.hash)) apply(stored);
    setShelf(readShelf());
    load();
    engine.current = createEngine(
      canvas.current!,
      (m) => {
        edit((s) => {
          s.marks.push(m);
          while (
            s.marks.length > 128 ||
            s.marks.reduce((n, mark) => n + mark.points.length, 0) > 16384
          )
            s.marks.shift();
        });
      },
      setBackend,
      () => {
        collapse(true);
        setPanel(null);
      },
    );
    engine.current.setScene(current.current);
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.matches("input,textarea")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo(e.shiftKey);
      }
      if (e.key === "Escape") {
        setPanel(null);
        setRest(false);
        collapse(false);
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("hashchange", load);
    return () => {
      aiGeneration.current++;
      engine.current?.destroy();
      window.removeEventListener("keydown", key);
      window.removeEventListener("hashchange", load);
    };
  }, []);
  useEffect(() => {
    engine.current?.setScene(scene);
  }, [scene]);
  useEffect(() => {
    if (panel) document.querySelector<HTMLElement>(".instrument-sheet button")?.focus();
  }, [panel]);
  const pattern = (weave: Weave) => {
    const s = sceneFromScore(
      sproutScore(
        weave,
        current.current.presentation.segments,
        current.current.presentation.mode,
        mulberry32(crypto.getRandomValues(new Uint32Array(1))[0]),
      ),
    );
    s.marks = cloneScene(current.current).marks;
    commit(s);
  };
  const link = () => `${location.origin}${location.pathname}#scene=${encodeScene(current.current)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link());
      setNotice("Exact scene link copied.");
    } catch {
      setNotice("Copy unavailable. Select the scene link below.");
    }
  };
  const exportImage = async (caption = false) => {
    try {
      const blob = await engine.current!.export(cloneScene(current.current), caption);
      const url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = "lumenfold.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setNotice("Image export unavailable. Please try again.");
    }
  };
  const ask = async (fresh: boolean) => {
    if (busy || !prompt.trim()) return;
    const source = cloneScene(current.current),
      token = ++aiGeneration.current;
    setBusy(true);
    setNotice("");
    const score: FoldScore = {
      title: source.title,
      line: source.line,
      segments: source.presentation.segments,
      mode: source.presentation.mode,
      strokes: source.layers.map((l) => l.spec),
    };
    try {
      const result = await foldWithGrok({ data: { prompt, current: fresh ? null : score } });
      if (token !== aiGeneration.current) return;
      if (result.ok) {
        const next = sceneFromScore(result.score);
        if (!fresh) next.marks = source.marks;
        commit(next);
        setPrompt("");
        setPanel(null);
      } else setNotice(result.error);
    } catch {
      setNotice("Grok could not connect. Your fold is safe.");
    } finally {
      setBusy(false);
    }
  };
  const toggle = (p: Panel) => {
    collapse(false);
    setPanel(panel === p ? null : p);
  };
  return (
    <main className={`instrument ${rest ? "resting" : ""}`}>
      <canvas
        ref={canvas}
        className="fold-canvas"
        data-render-state="pending"
        aria-label="Drawing surface. Drag to add a mirrored vector mark."
      />
      {!rest && (
        <>
          <header className="instrument-title">
            <span>LUMENFOLD / GENESIS</span>
            <h1>{scene.title}</h1>
            <p>{scene.line || "A little light, folded by you."}</p>
          </header>
          <div className="instrument-bottom">
            {panel && (
              <section className="instrument-sheet" aria-label={`${panel} panel`}>
                <div className="sheet-heading">
                  <h2>
                    {panel === "more"
                      ? "Your instrument"
                      : panel === "ask"
                        ? "Ask Grok"
                        : panel === "biogenesis"
                          ? "BioGenesis"
                          : panel}
                  </h2>
                  <button onClick={() => setPanel(null)} aria-label="Close panel">
                    ×
                  </button>
                </div>

                {panel === "pattern" && (
                  <div className="pattern-grid">
                    {WEAVES.map((w, i) => (
                      <button
                        key={w.id}
                        onClick={() => pattern(w.id)}
                        aria-pressed={scene.layers[0]?.spec.weave === w.id}
                      >
                        <span className="pattern-symbol" aria-hidden>
                          {["〰", "◎", "∿", "❀", "⁙", "⁘"][i]}
                        </span>
                        <strong>{w.label}</strong>
                        <small>{w.line}</small>
                      </button>
                    ))}
                  </div>
                )}
                {panel === "palette" && (
                  <div className="palette-list">
                    {MODES.map((m) => (
                      <button
                        key={m.id}
                        aria-pressed={scene.presentation.mode === m.id}
                        onClick={() =>
                          edit((s) => {
                            s.presentation.mode = m.id;
                          })
                        }
                      >
                        <i className={`swatch swatch-${m.id}`} />
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}
                {panel === "symmetry" && (
                  <label className="symmetry-label">
                    {scene.presentation.segments} mirrored folds
                    <input
                      aria-label="Symmetry"
                      type="range"
                      min="3"
                      max="12"
                      value={scene.presentation.segments}
                      onChange={(e) =>
                        edit((s) => {
                          s.presentation.segments = Number(e.target.value);
                        })
                      }
                    />
                    <small>Three to twelve · marks keep their original fold</small>
                  </label>
                )}
                {panel === "ask" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void ask(false);
                    }}
                  >
                    <label htmlFor="fold-note">Describe a feeling, or a change</label>
                    <input
                      id="fold-note"
                      maxLength={160}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="A quiet garden after rain"
                    />
                    <div className="action-row">
                      <button disabled={busy || !prompt.trim()} type="submit">
                        {busy ? "Folding…" : "Revise this fold"}
                      </button>
                      <button
                        disabled={busy || !prompt.trim()}
                        type="button"
                        onClick={() => void ask(true)}
                      >
                        New fold
                      </button>
                    </div>
                    <small>Revise keeps your marks. New fold starts fresh.</small>
                  </form>
                )}
                {panel === "shelf" && (
                  <>
                    <p>Saved on this device · {shelf.length}/12</p>
                    <button
                      onClick={() => {
                        if (saveToShelf(current.current)) {
                          setShelf(readShelf());
                          setNotice("Fold saved to shelf.");
                        } else setNotice("Shelf storage unavailable.");
                      }}
                    >
                      Save current fold
                    </button>
                    <div className="shelf-list">
                      {shelf.map((s, i) => (
                        <button
                          key={i}
                          onClick={() => {
                            commit(s);
                            setPanel(null);
                          }}
                        >
                          <strong>{s.title}</strong>
                          <small>
                            {s.presentation.segments} folds · {s.layers[0]?.spec.weave || "Drawing"}{" "}
                            · {s.marks.length} marks
                          </small>
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() =>
                        edit((s) => {
                          s.layers = [];
                          s.marks = [];
                          delete s.source;
                          s.title = "A clean fold";
                          s.line = "Draw something only you could make.";
                        })
                      }
                    >
                      Clear current
                    </button>
                  </>
                )}
                {panel === "gift" && (
                  <>
                    <p>A fold, exactly as you made it.</p>
                    <div className="action-row">
                      <button
                        onClick={async () => {
                          try {
                            if (navigator.share)
                              await navigator.share({ title: current.current.title, url: link() });
                            else await copy();
                          } catch {
                            setNotice("Share cancelled. You can still copy the link.");
                          }
                        }}
                      >
                        Share scene
                      </button>
                      <button onClick={() => void copy()}>Copy link</button>
                      <button onClick={() => void exportImage()}>Save PNG</button>
                      <button onClick={() => void exportImage(true)}>Gift PNG · caption</button>
                    </div>
                    <input
                      aria-label="Exact scene link"
                      readOnly
                      value={typeof window === "undefined" ? "" : link()}
                      onFocus={(e) => e.target.select()}
                    />
                  </>
                )}
                {panel === "biogenesis" && <BioGenesisPanel scene={scene} onCompile={commit} />}
                {panel === "more" && (
                  <>
                    <div className="action-row">
                      <button disabled={!past.current.length} onClick={() => undo()}>
                        Undo
                      </button>
                      <button disabled={!future.current.length} onClick={() => undo(true)}>
                        Redo
                      </button>
                      <button onClick={() => pattern(WEAVES[Math.floor(Math.random() * 6)].id)}>
                        Randomize
                      </button>
                      <button onClick={() => setPanel("biogenesis")}>BioGenesis</button>
                      <button onClick={() => setPanel("shelf")}>Shelf</button>
                      <button onClick={() => setPanel("gift")}>Gift</button>
                      <button
                        onClick={() => {
                          setRest(true);
                          setPanel(null);
                        }}
                      >
                        Rest
                      </button>
                    </div>
                    <small>Geometry · {backend}</small>
                  </>
                )}
              </section>
            )}
            <p className="instrument-notice" role="status">
              {notice}
            </p>
            {collapsed ? (
              <button
                className="dock-handle"
                onClick={() => collapse(false)}
                aria-label="Open instrument"
              >
                —
              </button>
            ) : (
              <nav className="instrument-dock" aria-label="Instrument controls">
                <button onClick={() => toggle("pattern")}>
                  {scene.layers[0]?.spec.weave || "Pattern"}
                </button>
                <button onClick={() => toggle("palette")}>Palette</button>
                <button onClick={() => toggle("symmetry")}>{scene.presentation.segments}×</button>
                <button onClick={() => toggle("ask")}>Ask</button>
                <button onClick={() => toggle("more")} aria-label="More and shelf">
                  •••
                </button>
              </nav>
            )}
          </div>
        </>
      )}
      {rest && (
        <button className="wake" onClick={() => setRest(false)} aria-label="Wake instrument">
          Wake
        </button>
      )}
    </main>
  );
}
