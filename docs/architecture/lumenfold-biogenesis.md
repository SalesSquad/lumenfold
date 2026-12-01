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

## NVIDIA GenMol (optional, server-only)

Contract source: [NVIDIA GenMol skill](https://github.com/NVIDIA/skills/blob/main/skills/bionemo-genmol-nim/SKILL.md)
and [API reference](https://docs.api.nvidia.com/nim/reference/nvidia-genmol).

Hosted POST: `https://health.api.nvidia.com/v1/biology/nvidia/genmol/generate`.
Server handlers read `NGC_API_KEY`, with `NVIDIA_API_KEY` as fallback. Credentials
and optional `NVIDIA_GENMOL_BASE_URL` override never enter browser responses.
Loopback local NIM uses `http://localhost:8000/generate` with no inference auth
after the operator has established readiness. Endpoint overrides are accepted only
for loopback hosts; non-loopback inference is pinned to NVIDIA's exact documented
hosted endpoint so a credential cannot be forwarded to an arbitrary HTTPS service.
Embedded credentials, query strings and fragments are rejected.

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

Validation on the native checkout (2026-12-01): Rust formatting/tests, WASM
rebuild, core/BioGenesis tests, typecheck, production build and standard-library
Python tests pass. Browser interaction QA covers all three examples, malformed
input recovery, mobile layout/provenance, and generated-result selection/failure
through a loopback mock. No hosted NVIDIA request or GPU computation was run.
The broader template script suite retains 12 failures: four require absent
ignored `.grok/skills/og` documentation, and eight assume template branding instead
of this app's existing Lumenfold metadata. An untouched HEAD archive reproduces
all 12 (plus four missing auth-off configuration failures fixed here). These are
separate from the passing affected checks; no assertions were removed to hide them.
The native checkout now records the supported auth-off app flag explicitly.
