# Lumenfold

A drawing kaleidoscope. Drag anywhere and the stroke mirrors around the center.

Ask Grok for a fold: a few words become a named pattern, with its own symmetry and color. Drawing, freeze, randomize, and PNG export work without it.

## Run

```bash
npm install
npm run dev
```

The Fold button calls the xAI API from the server. Set `XAI_API_KEY` in the environment. The key never reaches the browser.

## Source-owned core contract

The source-owned core is independent of the renderer, React stage and routes. The
Genesis instrument consumes it through a scene-driven Canvas renderer with an immediate
deterministic JS path and a lazy Rust/WASM upgrade.

- `crates/lumenfold-core` owns bounded Rust geometry for all six curve families,
  dihedral folding, arc-length resampling, quantization and UTF-8 FNV-1a hashing.
- `src/lib/core/geometry.ts` exposes path-major folded geometry. Each rotation
  has separate original/mirrored paths; seed and lace are point clouds. The
  deterministic JS fallback uses the original equations in `kaleid.ts`. Numerical
  results need not be bit-identical across Rust/libm and JS (especially lace).
- The default loader initializes WASM lazily in the browser, imports the binary
  through Vite's `?url` asset pipeline, and caches initialization. SSR never
  fetches WASM and uses JS. Node callers can inject an initialized backend; the
  tests initialize the same checked-in web package from binary bytes. Failed or
  malformed backends fall back to JS without changing the scene.
- `src/lib/scene.ts` owns `lumenfold.scene/v2`: generated layers, normalized vector
  marks and presentation. It migrates legacy FoldScore data, deep-clones edits,
  rebuilds known fields, rejects unsupported versions and bounds untrusted data.
  Limits: 12 layers, 128 marks, 2,048 points per mark, 16,384 total points, 12 shelf
  entries and 2,000,000 characters per URL token. Marks preserve symmetry, hue,
  width and opacity. Scene titles/lines are plain text, never trusted HTML.
- URL tokens contain UTF-8 JSON encoded as base64url, not encrypted data. Hashes
  are non-cryptographic identity hints; shelf dedup compares canonical JSON.
  Storage corruption, denial and quota failures are handled without throwing.
  Opening a shared scene updates only the current scene; shelf writes require
  explicit `saveToShelf`. Current/shelf storage remains local to the browser.

## Rebuild and verify

Install Rust via rustup with the pinned `rust-toolchain.toml` (including rustfmt
and `wasm32-unknown-unknown`) and install the matching CLI once:

```bash
cargo install wasm-bindgen-cli --version 0.2.130 --locked
npm run core:check
npm run test:core:loader
```

`wasm:build` runs locked release compilation and `wasm-bindgen --target web`,
checks the CLI version and enforces a 128 KiB binary budget. Check in **all**
outputs under `src/lib/core/wasm/` (JS glue, declarations and binary); consumers
can run the app and Node core tests without Rust. Do not edit generated glue.
`Cargo.lock` pins the Rust dependency graph.

Individual checks: `cargo fmt --check`, `cargo test --locked`, `npm run wasm:build`,
`npm run test:core`, and `npm run typecheck`. Product tests cover folded rendering and
vector-mark persistence alongside the scene and core suites. `test:core:loader` additionally uses
Vite and Playwright Chromium to exercise actual browser WASM initialization and
SSR fallback; install Chromium with `npx playwright install chromium` if absent.
The platform-template suite in `npm test` remains separate from core qualification;
its failures must not be hidden or weakened to qualify this foundation.

## BioGenesis

Open **More → BioGenesis** to compile local SMILES molecules or PDB CA backbones
into the existing canvas. Caffeine, aspirin and a small synthetic PDB example are
included. A successful compile can also produce a source-bound OpenUSD (`.usda`)
stage with instanced atom prototypes and bond curves for Omniverse, ClayKit and
WorldKit handoffs; the source graph remains panel-local and is not persisted in the
scene. Optional NVIDIA GenMol accepts SAFE input and offers result selection; server
configuration does not establish live readiness. See [BioGenesis contracts, limits
and checks](docs/architecture/lumenfold-biogenesis.md) and the [optional nvMolKit
worker](services/biogenesis-worker/README.md).
