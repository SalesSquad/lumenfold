# BioGenesis

Open **More → BioGenesis**. Choose caffeine, aspirin, or the synthetic six-residue
backbone; compile locally, or paste your own bounded SMILES/PDB. The result uses
the existing Lumenfold canvas, undo, shelf, scene links and export. No new account,
database, scientific package or GPU dependency is required by the app.

## Source and digest contracts

`src/lib/source.ts` defines strict `lumenfold.source/v1`: kind (`molecule`,
`protein`, `pose`, `generic-graph`, `point-cloud`), nonempty nodes, undirected
edges and provenance. IDs are unique ASCII slugs; edges reference existing nodes,
never self-connect or repeat a pair, and order is 1, 1.5, 2 or 3. Unknown fields,
wrong types, nonfinite/out-of-range coordinates and excessive counts are rejected.
Display text is bounded and stripped of control/bidi/angle characters. Limits:
4,096 nodes, 8,192 edges, coordinates ±1,000,000. Source parsing does not certify
chemical validity, activity or safety.

Two separate, non-cryptographic, 16-character UTF-8 FNV-1a 64-bit digests:

- `provenance.inputDigest`: hash of the exact raw input string, including whitespace.
  Local parsers compute it, rather than accepting a digest from a caller. A generic
  source importer can only validate its syntax; without raw input it cannot verify it.
- `digestSource(source)` / scene `structuralDigest`: hash of canonical schema, kind,
  nodes and edges. Provenance is completely excluded. Validated nodes sort by ID,
  edges by their ordered endpoint pair; field ordering is rebuilt. This is stable
  across array/endpoint reordering, but not a chemical graph-isomorphism identity.

The compiler orders its graph canonically and seeds rendering from structural
identity. Changing a caller's input digest cannot change geometry. Scene v2 gains
optional bounded metadata only (kind/counts, label, provider/model, input and
structural digests, method/version). Raw SMILES, PDB, source nodes and edges are
never stored in a scene, shelf, link or poster. Raw text remains in panel memory
until it unmounts. Existing scenes without metadata retain their canonical hash.
`hash.ts` is dependency-free and preserves the Rust-compatible FNV contract.

## Local compiler limits

SMILES supports organic-subset atoms, bracket atoms/isotopes/charges, branches,
bonds, aromatic rings, one/two-digit ring closure and disconnected components.
Maximum input is 32,768 characters / 4,096 atoms. Stereo (`@`, `/`, `\`), atom maps,
extended syntax and SAFE templates are rejected explicitly. This is a practical
syntax parser, not RDKit or a valence/stereochemistry evaluator.

PDB accepts up to 1,000,000 characters, 20,000 lines and 4,096 atom records. It uses
first-model CA atoms, blank/A alternate locations, chain/residue/insertion IDs,
finite fixed-width coordinates and optional HETATM ligands. Backbone connections
respect chain, TER, residue gaps and a 5 Å distance cap; CONECT links are explicit,
including records following ENDMDL. No ligand bonds are inferred from proximity.

Graph placement uses deterministic BFS plus 120 bounded relaxation passes.
Coordinates use a fixed-sweep covariance principal-axis projection with stable
axis signs/tie rules. Both center and normalize radius to 0.78. Bond/dot primitive
topology prevents fictitious lines between unrelated atoms. Compilation checks the
scene vector budget and emits finite normalized marks.

## OpenUSD handoff

After a successful compile, the panel can export a deterministic ASCII OpenUSD
artifact (`.usda`). The sanitized source graph is retained only in that mounted
panel; it is still not written into the Lumenfold scene, shelf or share link. A
reopened scene therefore preserves bounded provenance but must be recompiled before
OpenUSD export.

The stage uses one component Xform, element-specific Sphere prototypes reused by
PointInstancer prims, and one linear BasisCurves prim with a two-point curve per
source edge. Uniform widths and an explicit bond-order primvar preserve edge order
without duplicating full atom geometry. Element groups, nodes and undirected edges
use canonical order. Sibling prototype and instancer identifiers are allocated
deterministically, reserving natural names before collision suffixes. Unknown
style names use an explicit fallback. Every boundable prim includes a computed
extent, including prototype-local sphere extents. Invalid byte budgets fail before
source processing.

Complete source 3D coordinates are centered and authored in angstrom stage units
(`metersPerUnit = 1e-10`, Y-up). Sources without complete 3D coordinates use the
existing deterministic graph layout in a declared zero-Z plane. The stage contains
only bounded provenance and structural digests, counts, provider/model, compiler
method/version and position method; it never includes raw SMILES/PDB, credentials
or scene links. Output is capped at 4 MiB.

This is implemented static OpenUSD authoring for downstream Omniverse, ClayKit and
WorldKit workflows. It does not establish that Omniverse, RTX rendering, a GPU or a
scientific simulation executed, and it is not an NVIDIA endorsement.

## NVIDIA GenMol (optional, server-only)

Contract source: [NVIDIA GenMol skill](https://github.com/NVIDIA/skills/blob/main/skills/bionemo-genmol-nim/SKILL.md)
and [API reference](https://docs.api.nvidia.com/nim/reference/nvidia-genmol).

Hosted POST: `https://health.api.nvidia.com/v1/biology/nvidia/genmol/generate`.
Server handlers read `NGC_API_KEY`, with `NVIDIA_API_KEY` as fallback. Credentials
and optional `NVIDIA_GENMOL_BASE_URL` override never enter browser responses.
Loopback local NIM uses `http://localhost:8000/generate` with no inference auth
after the operator has established readiness. Endpoint overrides are accepted only
for loopback hosts with the exact `/generate` path; non-loopback inference is pinned
to NVIDIA's exact documented hosted endpoint so a credential cannot be forwarded
to an arbitrary HTTPS service. Embedded credentials, query strings and fragments
are rejected.

```json
{
  "smiles": "[*{20-30}]",
  "num_molecules": 8,
  "temperature": "1",
  "noise": "1",
  "step_size": 1,
  "scoring": "QED",
  "unique": true
}
```

Despite its name, **request `smiles` contains SAFE notation**. No arbitrary
SMILES→SAFE conversion is supplied; safe-mol is not installed. The adapter accepts counts 1..1000 while the product UI caps a manual request at 32.
Temperature is a STRING representing 0.01..10, noise is a STRING representing
0..2, step size is an integer 1..10, scoring is `QED|LogP`, unique is boolean.

Success: `{status:"success", molecules:[{smiles:string, score:number}]}`.
Failure: `{status:"failed", error:string}`. Output SMILES is ordinary molecular
SMILES, compiled with the local parser's documented limits; unsupported syntax
gets a local error without losing results. The UI displays scores and lets the
viewer select before compiling. Configuration status is not a readiness or live
inference claim. No automatic generation or paid readiness probe runs. Generation
is user initiated, uses a 30-second timeout, bounds response bytes/counts and
returns safe generic errors without upstream details. Tests use mocked fetch only.

## Optional nvMolKit boundary

See [worker README](../../services/biogenesis-worker/README.md). `--check` and
`--dry-run` use only Python's standard library. `--runtime` alone imports optional
RDKit, PyTorch and nvMolKit; no CPU fallback or synthetic fingerprint output.
Runtime tests inject mock modules; they do not prove GPU execution.

## Checks

```sh
npm run test:biogenesis
npm run test:biogenesis:worker
npm run core:check
npm run build
npm run test:core:loader
```

`startup.sh` works both in the original sandbox and this checkout, using the
supported npm development command. Browser smoke outputs live under `screenshots/`
on native hosts (or `/workspace/screenshots/` in the sandbox). Built-output smoke
is compared against development output. Build runs the existing migration helper
with auth/DB disabled; this feature adds neither routes nor migrations for them.

Validation on the native checkout (2026-12-01): 5 Rust tests, 17 scene/renderer
core tests, 18 BioGenesis/OpenUSD tests and 6 standard-library worker tests pass.
Rust formatting, the 40,834-byte WASM rebuild, typecheck, browser WASM/SSR loader
and the Vercel/Nitro development build also pass. Browser interaction QA at
1280×800 and 390×844 covers caffeine, aspirin and backbone compilation, bounded
scene provenance, OpenUSD download, stale-export clearing, zero horizontal overflow
and no console/page errors. Separate browser checks prove both unconfigured and
loopback-configured GenMol presentation without issuing an inference request.

The final caffeine, aspirin and backbone USDA artifacts pass
`/usr/bin/usdchecker`; caffeine also round-trips through `usdcat`. Blender 5.2 LTS
imports caffeine (12 objects, 4 meshes) and backbone (8 objects, 2 meshes)
successfully from clean factory-startup sessions. These checks establish static USD
compatibility only. No hosted NVIDIA request, Omniverse runtime, RTX render or GPU
computation was run.
The broader template script suite retains 12 failures: four require absent
ignored `.grok/skills/og` documentation, and eight assume template branding instead
of this app's existing Lumenfold metadata. An untouched HEAD archive reproduces
all 12 (plus four missing auth-off configuration failures fixed here). These are
separate from the passing affected checks; no assertions were removed to hide them.
The native checkout now records the supported auth-off app flag explicitly.

## Repeatable OpenUSD qualification

Run `npm run qualify:openusd` from a clean tracked Git checkout with OpenUSD's
`usdchecker` installed. It generates four fixed public/synthetic fixtures in a
private temporary directory, verifies exact artifact byte counts and SHA-256
readback, and runs `usdchecker --strict`. A missing validator, timeout, nonzero
exit or missing success marker fails qualification. The JSON receipt on stdout
binds each result to the source revision, artifact digest and execution platform.
The tool version is null if the executable does not support a version query.

Use `npm run qualify:openusd -- --export-only` for explicitly unvalidated export
checks in a sandbox without OpenUSD. The output must not be interpreted as a
validator pass. No private inputs, external inference, GPU runs or asset uploads
are performed. The receipt is local evidence, not a Nexus artifact-bridge receipt;
use the existing [Nexus artifact bridge](https://github.com/SalesSquad/agents/blob/main/skills/nexus-artifact-bridge/SKILL.md)
for any separately authorized transport. See [OpenUSD toolset](https://openusd.org/release/toolset.html)
and [NVIDIA asset validation](https://docs.nvidia.com/learn-openusd/latest/data-exchange/asset-validation/what-is-asset-validation.html).

## W04 bounded performance qualification

The existing graph layout retains its arithmetic order and 120 passes, but
preindexes edge endpoints and reuses binary64 delta buffers rather than allocating
node objects and resolving IDs every iteration. OpenUSD export reuses the already
computed structural digest. No source or artifact limits are increased.

Compare with a clean baseline checkout using
`node --experimental-strip-types scripts/benchmark-openusd.mjs /path/to/baseline`.
The benchmark uses four synthetic 4096-node graphs including an 8192-edge graph,
a source-coordinate graph and disconnected nodes. It requires exact USDA parity
before reporting five alternating timings per fixture and source revisions.
Measurements are host-specific, not GPU or scientific throughput evidence.
The separate test runs through `npm run test:biogenesis:scale`.

## W05 Rust source-coordinate kernel

The existing lumenfold-core crate now includes a bounded binary64 XYZ centering
kernel exposed through the existing wasm-bindgen module. Its numeric slice ABI
accepts at most 4096 XYZ triples, rejects nonfinite and out-of-range values and
retains source/v1 centering semantics. See [wasm-bindgen numeric slices](https://wasm-bindgen.github.io/wasm-bindgen/reference/types/number-slices.html).
The browser export can use an already initialized module, but never starts a
new fetch on export. Each result must match the JS reference exactly; missing,
malformed or divergent results fall back. Graph layout, raw data handling,
provenance and USDA format are unchanged. This is a parity-gated migration,
not a performance claim. Run the WASM parity test with
`node --experimental-strip-types --test src/lib/core/biogenesis-wasm.test.ts`.

## W06 Nexus evidence handoff

The existing Agents bridge is pinned at commit `ed02120de9d126f124dcc0aec843767a07c7b4f8`,
Git blob `563ded54cb7d55926aa6c5c47d496295c898f2b9`. Obtain its original
`skills/nexus-artifact-bridge/scripts/artifact_bridge.py` from that revision;
no bridge implementation is duplicated. Use a clean Lumenfold checkout:

```sh
node --experimental-strip-types scripts/nexus-openusd.mjs pack /path/to/artifact_bridge.py /private/evidence.zip
node --experimental-strip-types scripts/nexus-openusd.mjs receive /path/to/artifact_bridge.py /private/inbox/evidence.zip PRODUCER_SHA256 /private/receiver
```

Pack strictly validates four built-in fixtures, binds exact source and package-lock
SHA-256, snapshots the pinned bridge and packages only four USDA files and the
qualification receipt. Receive uses the original bridge, an independent producer
archive digest, the same source revision and lock, and regenerates all four exports
locally for byte parity. Producer validation and receiver replay are distinct;
no receiver usdchecker run is implied. Move the original ZIP via the approved
private binary file service and retain the producer digest independently; the
CLI does not upload, publish, grant authority or attest transport. A same-host
roundtrip is not cross-host transfer. This is digest-bound evidence, not signed
SLSA provenance or an in-toto attestation.

## W07 headless OpenUSD consumer qualification

Run `npm run qualify:blender -- /absolute/path/to/Blender` from a clean checkout.
The existing strict qualification produces four fixed fixtures; a fifth uses
4096 source-coordinate nodes and 8192 edges. Blender runs headless with automatic
script execution disabled and a nonzero Python error exit. Its bundled pxr
runtime opens the exact SHA-256-pinned stage, checks stage units and default prim,
prototype targets, per-instance transforms and bond topology. The real Blender
import must preserve local positions, point counts, instancing modifiers, sphere
meshes and curve-domain bond order. Unit conversion is explicitly disabled for
local-coordinate comparison, not for physical-scale rendering. No user-supplied
assets are loaded. The receipt is bound to the exact source and fixture hashes.
See [OpenUSD PointInstancer](https://openusd.org/release/api/class_usd_geom_point_instancer.html)
and [NVIDIA instancing](https://docs.omniverse.nvidia.com/usd/latest/learn-openusd/independent/modularity-guide/instancing.html).

World Engine's current numerical request is a separate, profile-specific
scientific contract ([contracts/README.md](https://github.com/SalesSquad/computational-world-engine/blob/main/contracts/README.md)).
Do not treat display geometry as physical model input or proof. No WorldIR
adapter, Kit execution, rendered equivalence or cross-host transport is claimed.
Use the W06 Nexus evidence bridge for separately authorized artifact handoffs.

## Enterprise boundary hardening

GenMol endpoint admission also forbids HTTP redirects (including loopback
redirects), cancels failed response bodies and aborts oversized streams without
waiting for upstream cancellation. Malformed UTF-8 is rejected before JSON
parsing. The real loopback regression verifies that a redirected request never
reaches the unadmitted path; no external inference is used. See the
[OWASP SSRF prevention guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).
The existing core test command includes the maximum-size export regression.
The native Rust toolchain and crate minimum follow the portfolio's 1.100.1
baseline. These are bounded engineering checks, not clinical or enterprise
deployment authorization. Existing external runtime gates remain separate.
