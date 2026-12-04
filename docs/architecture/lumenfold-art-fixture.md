# Lumenfold synthetic drawing coordinate fixture

This standalone check exercises exactly the ordinary kaleidoscope drawing logic
in [lumenfold 8dd057fe](https://github.com/SalesSquad/lumenfold/tree/8dd057fe3ad49a7b6e505d358bad7177439b020c).
It calls `foldPoints` and `quantizeStroke` on three fixed authored canvas
strokes. It verifies and stages only the two exact, small, non-worker
drawing source blobs before invoking their offline functions.
The browser, model routes, workers, and scene export are not involved.
The fixture has no external data, identifiers, or runtime side effects.

The compact provenance contract captures:

- a closed synthetic artwork origin, exact upstream commit and both Git blobs;
- the authored source stroke, segment count and ordered original/mirror paths;
- an exact SHA-256 per path set and a canonical manifest SHA-256;
- dimensionless integer ticks on a 1/4096 grid, with a rounding error of at
  most half a tick per axis (no empirical or confidence interval claim).

The manifest is sealed with canonical JSON, but the seal is not a signature.
The verifier requires exact deterministic replay and fails if a content change
was re-sealed without being produced by the exact source. Geometry IDs are
fixed; this is not a general coordinate/data importer. Unsupported metadata,
formats, path shape, nonintegers, domain extensions and over-limit files
are rejected rather than ignored. Running a new source revision against
these previous pins fails closed rather than silently updating the fixture.

## Run locally

Node 24+. The two exact historical source blobs are retained as a test-only
snapshot under `fixtures/art-coordinate-source-v1/`. The existing verifier
checks both original Git blob hashes before importing. The manifest, source
commit and pins remain unchanged; this is historical replay, not evidence for
current geometry. To use a separately fetched exact checkout, set
`LUMENFOLD_PINNED_OWNER` for the tests. From the repository root:

```sh
node --experimental-strip-types scripts/synthetic-coordinate-fixture.mjs \
  --verify fixtures/art-coordinate-source-v1 fixtures/art-coordinates-v1.json
node --experimental-strip-types --test scripts/synthetic-coordinate-fixture.test.mjs
```

Use `--write OWNER_ROOT NEW_FILENAME` to recreate a new file without overwriting
existing evidence. The fixture module and bounded CLI are not imported by the
app, and no existing route or package script is changed. The actual
qualification regenerated 3 cases, 44 paths and 206 points and verified five
tests including tampered files, false provenance, resealed wrong output and
changed code pins. The main drawing core already reports possible JS/Rust
numeric differences, so this is deliberately not a cross-backend equivalence
claim, and no OpenUSD adapter is added to the independent art surface.
