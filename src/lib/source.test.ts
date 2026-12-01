import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SOURCE_SCHEMA,
  sanitizeSource,
  cloneSource,
  canonicalSource,
  digestSource,
  sourceMetadata,
  sanitizeSourceMetadata,
} from "./source.ts";
import { hashText } from "./hash.ts";
import {
  parseSmiles,
  parsePdb,
  EXAMPLES,
  compileSource,
  layoutGraph,
  projectCoordinates,
} from "./biogenesis.ts";
import {
  canonicalScene,
  cloneScene,
  encodeScene,
  decodeScene,
  hashScene,
  sceneFromScore,
} from "./scene.ts";
const sample = () => parseSmiles("CCO");
test("strict generic source supports all kinds and preserves safe data only", () => {
  const s = sample();
  assert.equal(s.schema, SOURCE_SCHEMA);
  for (const kind of ["molecule", "protein", "pose", "generic-graph", "point-cloud"])
    assert.ok(sanitizeSource({ ...s, kind }));
  const clone = cloneSource(s);
  clone.nodes[0].label = "changed";
  assert.equal(s.nodes[0].label, "C");
  for (const bad of [
    null,
    [],
    { ...s, schema: "future" },
    { ...s, kind: "unknown" },
    { ...s, raw: "private" },
    { ...s, nodes: [] },
    { ...s, nodes: [s.nodes[0], s.nodes[0]] },
    { ...s, nodes: [{ ...s.nodes[0], label: 42 }] },
    { ...s, nodes: [{ ...s.nodes[0], raw: "private" }] },
    { ...s, nodes: [{ ...s.nodes[0], position: { x: NaN, y: 0, z: 0 } }] },
    { ...s, nodes: [{ ...s.nodes[0], position: { x: 1e7, y: 0, z: 0 } }] },
    { ...s, nodes: [{ ...s.nodes[0], id: "<bad>" }] },
    { ...s, provenance: { ...s.provenance, inputDigest: "bad" } },
    { ...s, edges: [{ from: "missing", to: "a1", order: 1 }] },
    { ...s, edges: [{ from: "a0", to: "a0", order: 1 }] },
    { ...s, edges: [{ from: "a0", to: "a1", order: 4 }] },
    { ...s, edges: [s.edges[0], { ...s.edges[0], from: "a1", to: "a0" }] },
  ])
    assert.equal(sanitizeSource(bad), null);
  assert.equal(
    sanitizeSource({ ...s, edges: [], nodes: [{ ...s.nodes[0], label: "<script>\u202e" }] })
      ?.nodes[0].label,
    "script",
  );
});
test("raw digest is exact UTF-8; structural canonical digest excludes provenance and input digest", () => {
  assert.equal(hashText("hello"), "a430d84680aabd0b");
  const a = sample(),
    b = cloneSource(a);
  b.provenance.inputDigest = "0".repeat(16);
  b.provenance.label = "different";
  b.nodes.reverse();
  b.edges.reverse();
  b.edges = b.edges.map((e) => ({ ...e, from: e.to, to: e.from }));
  assert.equal(canonicalSource(a), canonicalSource(b));
  assert.equal(digestSource(a), digestSource(b));
  assert.deepEqual(compileSource(a).marks, compileSource(b).marks);
  assert.deepEqual(compileSource(a).layers, compileSource(b).layers);
  assert.deepEqual(compileSource(a).presentation, compileSource(b).presentation);
  b.nodes[0].element = "N";
  assert.notEqual(digestSource(a), digestSource(b));
  assert.equal(parseSmiles(" CCO ").provenance.inputDigest, hashText(" CCO "));
  assert.equal(
    parsePdb(EXAMPLES.backbone.input).provenance.inputDigest,
    hashText(EXAMPLES.backbone.input),
  );
});
test("optional scene provenance roundtrips without raw data; legacy scene contract remains unchanged", () => {
  const scene = compileSource(sample()),
    copy = cloneScene(scene);
  assert.deepEqual(copy.source, sourceMetadata(sample()));
  assert.deepEqual(decodeScene(encodeScene(scene)), scene);
  assert.ok(scene.source?.structuralDigest);
  assert.equal(canonicalScene(scene).includes('"nodes"'), false);
  assert.equal(canonicalScene(scene).includes('"smiles"'), false);
  assert.equal(sanitizeSourceMetadata({ ...scene.source, raw: "private" }), null);
  assert.equal(
    cloneScene({ ...scene, source: { ...scene.source, nodeCount: Infinity } as never }).source,
    undefined,
  );
  const legacy = sceneFromScore({
    title: "Legacy",
    line: "",
    segments: 6,
    mode: "jewel",
    strokes: [
      { weave: "lace", freq: 3, sweep: 2, start: 1, drift: 0, phase: 0, scale: 1, hue: 120 },
    ],
  });
  assert.equal(legacy.source, undefined);
  assert.equal(hashScene(cloneScene(legacy)), hashScene(legacy));
});
test("practical SMILES branches, aromatic rings, disconnected ions and multi-digit rings", () => {
  assert.equal(parseSmiles(EXAMPLES.caffeine.input).nodes.length, 14);
  assert.equal(parseSmiles(EXAMPLES.aspirin.input).nodes.length, 13);
  assert.equal(parseSmiles("c1ccccc1").edges.filter((e) => e.order === 1.5).length, 6);
  assert.equal(parseSmiles("[Na+].[Cl-]").edges.length, 0);
  assert.equal(parseSmiles("C%12CCCCC%12").edges.length, 6);
  assert.equal(parseSmiles("CC(=O)O").edges.filter((e) => e.order === 2).length, 1);
  for (const input of [
    "",
    "C(",
    "C()",
    "(C)",
    "C1CC",
    "C11",
    "C1C1",
    "C..C",
    "C.",
    "C=",
    "C==O",
    "=CC",
    "C%1",
    "C1CC=1C1",
    "C/C=C\\C",
    "[C@H](O)N",
    "[C:1]",
    "[*{20-30}]",
    "C".repeat(4097),
  ])
    assert.throws(() => parseSmiles(input), Error, input);
});
test("PDB CA projection, ligand option, chains, gaps, TER, first model, alternate and CONECT", () => {
  const pdb = EXAMPLES.backbone.input,
    s = parsePdb(pdb);
  assert.equal(s.nodes.length, 6);
  assert.equal(s.edges.length, 5);
  const atom = (
    serial: number,
    res: number,
    x: number,
    record = "ATOM",
    name = "CA",
    chain = "A",
  ) =>
    `${record.padEnd(6)}${String(serial).padStart(5)}  ${name.padEnd(3)} ALA ${chain}${String(res).padStart(4)}    ${x.toFixed(3).padStart(8)}   0.000   0.000  1.00 20.00           C`;
  assert.equal(parsePdb([atom(1, 1, 0), atom(2, 3, 2)].join("\n")).edges.length, 0);
  assert.equal(parsePdb([atom(1, 1, 0), "TER", atom(2, 2, 2)].join("\n")).edges.length, 0);
  assert.equal(parsePdb([atom(1, 1, 0), atom(2, 2, 20)].join("\n")).edges.length, 0);
  assert.equal(
    parsePdb([atom(1, 1, 0), atom(2, 2, 2, "ATOM", "CA", "B")].join("\n")).edges.length,
    0,
  );
  const ligand = atom(7, 7, 0, "HETATM", "C1");
  assert.throws(() => parsePdb(ligand));
  assert.equal(parsePdb(ligand, { includeLigands: true }).nodes.length, 1);
  const linked = [atom(1, 1, 0), ligand, "ENDMDL", atom(8, 8, 2), "CONECT    1    7"].join("\n");
  assert.equal(parsePdb(linked, { includeLigands: true }).edges.length, 1);
  for (const bad of [
    "ATOM",
    atom(1, 1, 0).replace("0.000", "NaN  "),
    [atom(1, 1, 0), atom(1, 2, 2)].join("\n"),
  ])
    assert.throws(() => parsePdb(bad));
});
test("deterministic graph layout and projection produce finite normalized scenes with all primitives", () => {
  for (const s of [
    sample(),
    parseSmiles("C"),
    parseSmiles("C.C"),
    parseSmiles(EXAMPLES.caffeine.input),
    parsePdb(EXAMPLES.backbone.input),
  ]) {
    assert.deepEqual(layoutGraph(s), layoutGraph(s));
    assert.deepEqual(projectCoordinates(s), projectCoordinates(s));
    const scene = compileSource(s);
    assert.equal(canonicalScene(scene), canonicalScene(compileSource(s)));
    assert.equal(
      scene.marks.reduce((n, m) => n + m.points.length, 0),
      s.nodes.length + 2 * s.edges.length,
    );
    for (const mark of scene.marks)
      for (const p of mark.points) {
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
        assert.ok(Math.hypot(p.x, p.y) <= 0.780002);
      }
  }
  const a = parsePdb(EXAMPLES.backbone.input),
    b = cloneSource(a);
  b.nodes.forEach((n) => {
    n.position!.x += 100;
    n.position!.y -= 50;
  });
  assert.deepEqual(projectCoordinates(a), projectCoordinates(b));
  const same = cloneSource(a);
  same.nodes.forEach((n) => {
    n.position = { x: 0, y: 0, z: 0 };
  });
  assert.ok(projectCoordinates(same).every((p) => p.x === 0 && p.y === 0));
});
