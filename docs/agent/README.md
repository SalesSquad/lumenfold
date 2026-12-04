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


## BioGenesis: evidence and integration handoff

The implementation owner is this repository. Reuse the existing
[BioGenesis architecture contract](../architecture/lumenfold-biogenesis.md),
[optional worker boundary](../../services/biogenesis-worker/README.md),
and [Agents/Nexus access and communication contract](https://github.com/SalesSquad/agents/blob/main/docs/NEXUS_ACCESS_AND_COMMUNICATION.md).
Nexus is an access and coordination guide, not another runtime or credential store.
Do not start a competing writer or mirror the owning PR to a second task.

For a bounded integration review, separate four non-overlapping evidence lanes:

| Lane | Existing source | Evidence scope |
| --- | --- | --- |
| Source and scene contract | `src/lib/source.test.ts`, `src/lib/scene.test.ts` | Local deterministic tests, bounded metadata, privacy and scene compatibility |
| Asset interchange | `src/lib/openusd.test.ts` | Local artifact tests; separately run an actual OpenUSD validator and downstream import on approved non-sensitive fixtures |
| Runtime boundary | `services/biogenesis-worker/README.md` | Distinguish configuration, mock/dry-run and observed runtime evidence; do not activate external services or GPU jobs during documentation review |
| Product and integration | `package.json`, project agent guide, owning PR | Existing build/browser checks, exact revision and unresolved platform failures; coordinate via the owning PR |

Use the local sandbox first for applicable non-network checks. A compatible native
host or authorized external execution environment is a separate evidence lane,
not an automatic fallback or permission to spend. Do not copy credentials,
private inputs, or raw source graphs into PRs, receipts, or shared logs.
Do not introduce a new scheduler, provider adapter, or scientific inference path
as part of an evidence-only change.

Record each lane independently: exact Git revision, scope, command or observed
operation, tool version, fixture class (synthetic/public-approved), actual result
(pass/fail/not run), and bounded limitations. When an artifact is actually
produced, record its byte count and SHA-256 separately from the scene's existing
non-cryptographic identity digest. A missing runtime or artifact is **not run**;
an available configuration, previous PR, or mock response is not a live receipt.
Source changes invalidate only affected evidence lanes; do not relabel old
receipts as current.

For asset interchange, use the official
[OpenUSD toolset documentation](https://openusd.org/release/toolset.html) (observed version 26.11; record the actual installed version)
and [NVIDIA OpenUSD asset validation guidance](https://docs.nvidia.com/learn-openusd/latest/data-exchange/asset-validation/what-is-asset-validation.html).
Schema validation, downstream import and actual renderer execution are separate
claims. Retain the existing instancing approach; a passing static validator is
not proof of GPU execution, scientific correctness or production readiness.

Before merge, review the exact changed files and current PR head, preserve
unrelated baseline failures, and attach the appropriate evidence or explicit
not-run reasons to the owning PR. Documentation-only changes must not be reported
as new runtime integration, deployed capability, or scientific validation.
