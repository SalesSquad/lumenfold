import { test } from "node:test";
import assert from "node:assert/strict";
import { EXAMPLES, parsePdb, parseSmiles } from "./biogenesis.ts";
import { exportOpenUsd, OPENUSD_MAX_BYTES } from "./openusd.ts";
import { cloneSource } from "./source.ts";

test("molecular USDA is deterministic, canonical and source-bound", () => {
  const source = parseSmiles(EXAMPLES.caffeine.input, {
    label: "Caffeine",
    provider: "Local",
    model: "bounded-parser",
  });
  const first = exportOpenUsd(source);
  const reordered = cloneSource(source);
  reordered.nodes.reverse();
  reordered.edges.reverse();
  const second = exportOpenUsd(reordered);

  assert.deepEqual(second, first);
  assert.match(first.text, /^#usda 1\.0/m);
  assert.match(first.text, /defaultPrim = "LumenfoldBioGenesis"/);
  assert.match(first.text, /metersPerUnit = 1e-10/);
  assert.match(first.text, /upAxis = "Y"/);
  assert.match(first.text, /def PointInstancer "Atoms_C"/);
  assert.match(first.text, /def PointInstancer "Atoms_N"/);
  assert.match(first.text, /def PointInstancer "Atoms_O"/);
  assert.match(first.text, /def BasisCurves "Bonds"/);
  assert.match(first.text, /primvars:lumenfold:bondOrder/);
  assert.match(first.text, /lumenfold:positionMethod = "deterministic-graph-layout-2d"/);
  assert.equal(first.text.includes(EXAMPLES.caffeine.input), false);
  assert.equal(/\b(?:NaN|Infinity|-Infinity)\b/.test(first.text), false);
  assert.ok(first.bytes > 1000 && first.bytes <= OPENUSD_MAX_BYTES);
  assert.match(first.filename, /^lumenfold-caffeine-[0-9a-f]{16}\.usda$/);
});

test("atom prototypes are reused and every source edge becomes one linear curve", () => {
  const source = parseSmiles(EXAMPLES.aspirin.input, { label: "Aspirin" });
  const artifact = exportOpenUsd(source);
  const prototypeCount = [...artifact.text.matchAll(/def Sphere "Atom_/g)].length;
  const instancerCount = [...artifact.text.matchAll(/def PointInstancer "Atoms_/g)].length;
  const curveCounts = /int\[\] curveVertexCounts = \[([^\]]*)\]/.exec(artifact.text)?.[1] ?? "";
  const curves = curveCounts
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const bondOrders = /primvars:lumenfold:bondOrder = \[([^\]]*)\]/.exec(artifact.text)?.[1] ?? "";

  assert.ok(prototypeCount >= 2);
  assert.ok(prototypeCount < source.nodes.length);
  assert.equal(instancerCount, prototypeCount);
  assert.equal(curves.length, source.edges.length);
  assert.ok(curves.every((value) => value === "2"));
  assert.equal(
    bondOrders
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean).length,
    source.edges.length,
  );
  assert.equal(
    [...artifact.text.matchAll(/rel prototypes = \[<\/LumenfoldBioGenesis\/Prototypes\//g)].length,
    prototypeCount,
  );
});

test("source 3D coordinates are centered in angstrom stage units", () => {
  const pdb = [
    "ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00 20.00           C",
    "ATOM      2  CA  GLY A   2       2.000   0.000   0.000  1.00 20.00           C",
    "END",
  ].join("\n");
  const source = parsePdb(pdb, { label: "Two residue backbone" });
  const artifact = exportOpenUsd(source);

  assert.equal(artifact.positionMethod, "source-3d-centered");
  assert.match(artifact.text, /lumenfold:positionMethod = "source-3d-centered"/);
  assert.match(artifact.text, /\(-1, 0, 0\)/);
  assert.match(artifact.text, /\(1, 0, 0\)/);
  assert.match(artifact.text, /lumenfold:nodeCount = 2/);
  assert.match(artifact.text, /lumenfold:edgeCount = 1/);
});

test("graph fallback stays in a declared zero-Z plane", () => {
  const artifact = exportOpenUsd(parseSmiles("CCO", { label: "Ethanol graph" }));
  const positionBlocks = [
    ...artifact.text.matchAll(/point3f\[\] positions = \[([\s\S]*?)\n        \]/g),
  ];
  assert.ok(positionBlocks.length >= 2);
  for (const [, block] of positionBlocks) {
    const tuples = [...block.matchAll(/\(([^,]+), ([^,]+), ([^)]+)\)/g)];
    assert.ok(tuples.length > 0);
    assert.ok(tuples.every((match) => Number(match[3]) === 0));
  }
  assert.equal(artifact.positionMethod, "deterministic-graph-layout-2d");
});

test("filenames, metadata strings and byte budgets stay bounded", () => {
  const source = parseSmiles("CC", {
    label: '../../<Bad> "Name" 🧬',
    provider: "provider\nwith controls",
    model: "model",
  });
  const artifact = exportOpenUsd(source);
  assert.match(artifact.filename, /^lumenfold-bad-name-[0-9a-f]{16}\.usda$/);
  assert.equal(artifact.filename.includes("/"), false);
  assert.equal(artifact.text.includes("<Bad>"), false);
  assert.equal(artifact.text.includes("\nwith controls"), false);
  assert.throws(() => exportOpenUsd(source, { maxBytes: 64 }), /byte budget/);
  assert.throws(() => exportOpenUsd(source, { maxBytes: OPENUSD_MAX_BYTES + 1 }), /byte budget/);
});
