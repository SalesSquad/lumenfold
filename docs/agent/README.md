<!-- agent-layout:map:v1 -->
# Agent guide for SalesSquad/lumenfold

## Purpose and ownership

This guide covers work in `SalesSquad/lumenfold`.
A browser drawing instrument with versioned local scenes and bounded render paths.
Start with the project description in [`README.md`](../../README.md).
Confirm the responsible maintainer through the current project assignment or pull request.

## Source map

- Project contents — [`src`](../../src), [`services`](../../services), [`crates`](../../crates), [`server`](../../server), [`scripts`](../../scripts).
- Project definition — [`package.json`](../../package.json), [`Cargo.toml`](../../Cargo.toml).

## Develop and verify

Read [`README.md`](../../README.md) before selecting a change.
The root [`package.json`](../../package.json) declares `npm run test`. Review its implementation and run the relevant check for the change.

## Research and handoff

Check prior issues, pull requests, source material and verified results before repeating work. Keep private inputs with their authorized owner. Record the source revision, result, evidence and remaining limits in the current task or pull request.
<!-- agent-layout:map:end sha256=8b544dae6027c8e51fbffce6016629cb70d5c048a11fb64197174fab8c68f98a -->


## Project-specific routes

- [`src/routes/index.tsx`](../../src/routes/index.tsx): drawing route.
- [`src/components/kaleidoscope-stage.tsx`](../../src/components/kaleidoscope-stage.tsx): interaction and drawing surface.
- [`src/lib/scene.ts`](../../src/lib/scene.ts): scene format and migration.
- [`src/lib/core/geometry.ts`](../../src/lib/core/geometry.ts): geometry backend and fallback.
- [`crates/lumenfold-core/Cargo.toml`](../../crates/lumenfold-core/Cargo.toml): Rust geometry crate.
- [`docs/architecture/lumenfold-art-fixture.md`](../../docs/architecture/lumenfold-art-fixture.md): replay of authored two-dimensional art fixtures.

**Verification and limits**

- Run `npm run core:check`, `npm run test:core:loader` and `npm run build:dev` as applicable.
- Check drawing and scene restoration in a real browser. Distinguish current runs from older qualification receipts.

The drawing check is local and synthetic. An existing interface is not evidence that an optional worker, accelerated route or downstream system ran.
