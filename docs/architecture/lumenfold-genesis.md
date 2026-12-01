# Lumenfold Genesis architecture

Status: implemented on the `codex/lumenfold-genesis-20261201` development line.
Starting source: `f22b7bd846c751e4deb753969e6bacd10b5b781a`.

## Product boundary

Lumenfold remains a small, calm instrument. The larger capability is implemented below the interface rather than exposed as permanent chrome. A scene can combine one of six generated mathematical families with pressure-aware vector marks, exact presentation settings, history, a local shelf, sharing, and deterministic replay.

The first release is intentionally 2D. It is the reusable computation and scene foundation for later ClayKit, WorldKit, Titan, Drift Studio, Supericons, Taimi, and Taika adapters; those integrations are not claimed here.

## Source of truth

`lumenfold.scene/v2` is canonical. It contains bounded generated layers, normalized vector marks, and presentation. Canvas pixels are disposable caches and exported images. Undo/redo stores scenes, not raster snapshots. URL tokens and local storage use strict sanitization and bounded payloads; a shared scene becomes current but never enters the shelf without an explicit save.

## Compute path

The Rust 1.98.1 crate owns the bounded geometry contract for ribbon, hypotrochoid, harmonograph, superformula, phyllotaxis, and Peter de Jong families. Every family enters the same dihedral folding path. The browser paints a deterministic TypeScript result immediately, then replaces it with the lazy Rust/WASM result when initialization completes. SSR and malformed or unavailable WASM fall back safely to TypeScript.

The checked-in WebAssembly binary is 40,834 bytes, under the 128 KiB budget. Generated glue is rebuilt by `npm run wasm:build` and is not edited manually.

## Interaction and persistence

- Pattern, palette, and symmetry controls redraw the current scene immediately.
- Pointer and Pencil input commit quantized, resampled, normalized vector marks with the symmetry captured at drawing time.
- Scene history is bounded to 64 states; marks are bounded to 128 and 16,384 total points.
- The shelf is explicit, deduplicated, newest-first, and bounded to 12 scenes.
- `#scene=` preserves generated layers and marks. Legacy `#fold=` recipes migrate to v2.
- Gift and plain export repaint from scene state at 2048 × 2048 rather than copying the display bitmap.
- Grok is an optional server-side composition adapter. Core creation, drawing, persistence, replay, and export remain offline-capable.

## Qualification contract

The source-owned acceptance commands are:

```bash
npm run core:check
npm run test:core:loader
npm run build:dev
```

`test:core` covers Rust/JS geometry parity contracts, finite bounds, all six folded families, scene migration and sanitization, URL and shelf persistence, vector-mark round trips, renderer reconstruction, and art-field layout. Browser qualification additionally covers desktop and 390 × 844 mobile layouts, no horizontal overflow, pattern/palette/symmetry changes, drawing, undo/redo, shelf save/open, exact-link replay, Rest/Wake, and 2048-pixel export.

The legacy app-builder template suite has pre-existing fixture failures around missing `.grok/skills/og` and app-environment files. They are reported separately and are not weakened to qualify Lumenfold.

## Known limits

The current renderer is Canvas 2D consuming Rust-produced paths, not WebGPU. The shelf is browser-local. Live Grok composition requires `XAI_API_KEY`; absence returns a controlled product message. Multi-device cloud sync, audio, 3D, GPU particles, and cross-product adapters remain future work and are not represented as implemented.
