import {
  hashText,
  sanitizeScene,
  SCENE_SCHEMA,
  SCENE_LIMITS,
  type LumenfoldScene,
  type VectorMark,
} from "./scene.ts";
import {
  SOURCE_SCHEMA,
  SOURCE_LIMITS,
  cloneSource,
  canonicalSource,
  digestSource,
  sourceMetadata,
  plainSourceText,
  type LumenfoldSource,
  type SourceNode,
  type SourceEdge,
} from "./source.ts";

export const BIOGENESIS_VERSION = "1.0.0";
export const EXAMPLES = {
  caffeine: { label: "Caffeine", input: "Cn1c(=O)c2c(ncn2C)n(C)c1=O" },
  aspirin: { label: "Aspirin", input: "CC(=O)Oc1ccccc1C(=O)O" },
  backbone: {
    label: "Backbone",
    input: [
      "ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00 20.00           C",
      "ATOM      2  CA  GLY A   2       3.600   1.100   0.400  1.00 20.00           C",
      "ATOM      3  CA  SER A   3       5.300   3.900   2.200  1.00 20.00           C",
      "ATOM      4  CA  VAL A   4       3.100   6.600   3.700  1.00 20.00           C",
      "ATOM      5  CA  LEU A   5      -0.400   5.500   4.500  1.00 20.00           C",
      "ATOM      6  CA  ALA A   6      -1.900   2.200   3.100  1.00 20.00           C",
      "END",
    ].join("\n"),
  },
} as const;
export type BioOptions = { label?: string; provider?: string; model?: string };
function makeSource(
  kind: LumenfoldSource["kind"],
  input: string,
  nodes: SourceNode[],
  edges: SourceEdge[],
  method: string,
  options: BioOptions,
): LumenfoldSource {
  return cloneSource({
    schema: SOURCE_SCHEMA,
    kind,
    nodes,
    edges,
    provenance: {
      label: options.label || (kind === "protein" ? "Protein backbone" : "Molecular fold"),
      provider: options.provider || "Local",
      model: options.model || "",
      inputDigest: hashText(input),
      method,
      version: BIOGENESIS_VERSION,
    },
  });
}
function fail(message: string): never {
  throw new Error(message);
}
function inputBound(input: string, max: number) {
  if (typeof input !== "string" || !input.trim() || input.length > max)
    fail("Input is empty or exceeds the supported size.");
}
/** Practical syntax parser, not a valence, stereochemistry or chemical validity evaluator. */
export function parseSmiles(input: string, options: BioOptions = {}): LumenfoldSource {
  inputBound(input, 32768);
  const smiles = input.trim(),
    nodes: SourceNode[] = [],
    edges: SourceEdge[] = [],
    aromatic: boolean[] = [],
    stack: { atom: number; count: number }[] = [],
    rings = new Map<string, { atom: number; bond: number | null }>();
  let current = -1,
    bond: number | null = null,
    needAtom = true;
  const addEdge = (a: number, b: number, order: number | null) => {
    if (
      a === b ||
      edges.some(
        (e) => (e.from === `a${a}` && e.to === `a${b}`) || (e.from === `a${b}` && e.to === `a${a}`),
      )
    )
      fail("Duplicate or self ring bond.");
    if (edges.length >= SOURCE_LIMITS.edges) fail("Too many bonds.");
    edges.push({
      from: `a${a}`,
      to: `a${b}`,
      order: order ?? (aromatic[a] && aromatic[b] ? 1.5 : 1),
    });
  };
  for (let i = 0; i < smiles.length;) {
    const c = smiles[i];
    if (c === "(") {
      if (current < 0 || needAtom || bond !== null) fail("Branch must follow an atom.");
      stack.push({ atom: current, count: nodes.length });
      needAtom = true;
      i++;
      continue;
    }
    if (c === ")") {
      const branch = stack.pop();
      if (!branch || needAtom || bond !== null || nodes.length === branch.count)
        fail("Unmatched or empty branch.");
      current = branch.atom;
      needAtom = false;
      i++;
      continue;
    }
    if (c === ".") {
      if (needAtom || bond !== null || stack.length) fail("Invalid disconnected component.");
      current = -1;
      needAtom = true;
      i++;
      continue;
    }
    if ("-=#:".includes(c)) {
      if (current < 0 || bond !== null) fail("Misplaced bond.");
      bond = ({ "-": 1, "=": 2, "#": 3, ":": 1.5 } as Record<string, number>)[c];
      needAtom = true;
      i++;
      continue;
    }
    if (/\d/.test(c) || c === "%") {
      if (current < 0 || (needAtom && bond === null)) fail("Misplaced ring closure.");
      const ring = c === "%" ? smiles.slice(i + 1, i + 3) : c;
      if (!/^\d{1,2}$/.test(ring) || (c === "%" && ring.length !== 2))
        fail("Ring closure requires % followed by two digits.");
      i += c === "%" ? 3 : 1;
      const old = rings.get(ring);
      if (old) {
        if (bond !== null && old.bond !== null && bond !== old.bond)
          fail("Conflicting ring bonds.");
        addEdge(old.atom, current, bond ?? old.bond);
        rings.delete(ring);
      } else rings.set(ring, { atom: current, bond });
      bond = null;
      needAtom = false;
      continue;
    }
    let label: string, element: string, isAromatic: boolean;
    if (c === "[") {
      const end = smiles.indexOf("]", i + 1);
      if (end < 0 || end - i > 64) fail("Unclosed or oversized bracket atom.");
      label = smiles.slice(i + 1, end);
      // Isotopes and charges are labels; stereo and atom mapping are explicitly unsupported.
      const match =
        /^(\d{1,3})?(Cl|Br|[A-Z][a-z]?|[bcnops]|se|as)(H\d?)?((?:[+-]\d{0,2}|\+{2,3}|-{2,3}))?$/.exec(
          label,
        );
      if (!match)
        fail("Unsupported bracket atom (stereochemistry and atom mapping are not supported).");
      element = match[2];
      isAromatic = element === element.toLowerCase();
      i = end + 1;
    } else {
      const match = /^(Cl|Br|[BCNOPSFIbcnops])/.exec(smiles.slice(i));
      if (!match) fail(`Unsupported SMILES syntax at character ${i + 1}.`);
      label = element = match[0];
      isAromatic = element === element.toLowerCase();
      i += element.length;
    }
    if (nodes.length >= SOURCE_LIMITS.nodes) fail("Too many atoms.");
    const next = nodes.length;
    nodes.push({ id: `a${next}`, label, element: element[0].toUpperCase() + element.slice(1) });
    aromatic.push(isAromatic);
    if (current >= 0) addEdge(current, next, bond);
    current = next;
    bond = null;
    needAtom = false;
  }
  if (needAtom || stack.length || rings.size || bond !== null)
    fail("Incomplete SMILES: check branches, bonds and ring closures.");
  return makeSource("molecule", input, nodes, edges, "smiles-bfs-relax/principal-axes", options);
}

/** First model, primary alternate locations, CA backbone; optional ligands/CONECT. */
export function parsePdb(
  input: string,
  options: BioOptions & { includeLigands?: boolean } = {},
): LumenfoldSource {
  inputBound(input, SOURCE_LIMITS.input);
  const lines = input.split(/\r?\n/);
  if (lines.length > 20000) fail("PDB exceeds 20,000 lines.");
  const nodes: SourceNode[] = [],
    edges: SourceEdge[] = [],
    atoms = new Map<number, string>(),
    chainNodes = new Map<string, { node: SourceNode; insertion: string; segment: number }[]>();
  const conect: number[][] = [],
    residues = new Set<string>();
  let segment = 0,
    atomCount = 0,
    firstModelEnded = false;
  const numeric = (value: string) => {
    if (!value.trim() || !/^[+-]?\d+(?:\.\d+)?$/.test(value.trim()))
      fail("Invalid PDB numeric field.");
    return Number(value);
  };
  for (const line of lines) {
    const record = line.slice(0, 6).trim();
    if (record === "ENDMDL") {
      firstModelEnded = true;
      continue;
    }
    if (record === "TER") {
      segment++;
      continue;
    }
    if (record === "CONECT") {
      const parts = line.slice(6).match(/.{1,5}/g) || [];
      conect.push(parts.filter((s) => s.trim()).map(numeric));
      continue;
    }
    if (firstModelEnded || (record !== "ATOM" && record !== "HETATM")) continue;
    if (++atomCount > SOURCE_LIMITS.nodes) fail("PDB exceeds 4096 atom records.");
    if (line.length < 54) fail("Truncated PDB atom record.");
    const serial = numeric(line.slice(6, 11)),
      residueNumber = numeric(line.slice(22, 26));
    if (!Number.isInteger(serial) || serial < 0 || !Number.isInteger(residueNumber))
      fail("Invalid PDB atom or residue number.");
    const position = {
      x: numeric(line.slice(30, 38)),
      y: numeric(line.slice(38, 46)),
      z: numeric(line.slice(46, 54)),
    };
    if (
      Object.values(position).some(
        (v) => !Number.isFinite(v) || Math.abs(v) > SOURCE_LIMITS.coordinate,
      )
    )
      fail("PDB coordinates exceed finite bounds.");
    const name = line.slice(12, 16).trim(),
      alt = line[16],
      ligand = record === "HETATM";
    if (
      (alt !== " " && alt !== "A") ||
      (!ligand && name !== "CA") ||
      (ligand && !options.includeLigands)
    )
      continue;
    if (atoms.has(serial)) fail("Duplicate PDB atom serial.");
    const residue = line.slice(17, 20).trim(),
      chain = line.slice(21, 22).trim(),
      insertion = line.slice(26, 27).trim();
    const key = `${segment}:${chain}:${residueNumber}:${insertion}`;
    if (!ligand && residues.has(key)) continue;
    residues.add(key);
    const element = line.slice(76, 78).trim() || (ligand ? name.replace(/^\d+/, "")[0] : "C");
    const node: SourceNode = {
      id: `p${serial}`,
      label: `${residue} ${chain}${residueNumber}${insertion} ${name}`,
      element,
      residue,
      chain,
      residueNumber,
      position,
    };
    nodes.push(node);
    atoms.set(serial, node.id);
    if (!ligand) {
      const list = chainNodes.get(chain) || [];
      list.push({ node, insertion, segment });
      chainNodes.set(chain, list);
    }
  }
  const edgeKeys = new Set<string>();
  const edge = (from: string, to: string) => {
    const key = [from, to].sort().join(":");
    if (from !== to && !edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push({ from, to, order: 1 });
    }
  };
  for (const list of chainNodes.values()) {
    list.sort(
      (a, b) =>
        a.segment - b.segment ||
        a.node.residueNumber! - b.node.residueNumber! ||
        a.insertion.localeCompare(b.insertion, "en"),
    );
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1],
        b = list[i];
      // Do not invent a backbone across missing residues, TER, or physical gaps.
      const distance = Math.hypot(
        a.node.position!.x - b.node.position!.x,
        a.node.position!.y - b.node.position!.y,
        a.node.position!.z - b.node.position!.z,
      );
      if (
        a.segment === b.segment &&
        b.node.residueNumber! - a.node.residueNumber! <= 1 &&
        distance <= 5
      )
        edge(a.node.id, b.node.id);
    }
  }
  for (const [from, ...tos] of conect)
    for (const to of tos)
      if (atoms.has(from) && atoms.has(to)) edge(atoms.get(from)!, atoms.get(to)!);
  if (edges.length > SOURCE_LIMITS.edges || !nodes.length)
    fail("No supported PDB atoms, or too many connections.");
  return makeSource("protein", input, nodes, edges, "pdb-ca/principal-axes", options);
}

type XY = { x: number; y: number };
/** Deterministic BFS seed + bounded spring relaxation; ring closure edges exert the same force as branch bonds. */
export function layoutGraph(source: LumenfoldSource): XY[] {
  const n = source.nodes.length,
    lookup = new Map(source.nodes.map((a, i) => [a.id, i])),
    neighbors: number[][] = Array.from({ length: n }, () => []),
    from = new Uint32Array(source.edges.length),
    to = new Uint32Array(source.edges.length);
  for (let i = 0; i < source.edges.length; i++) {
    const e = source.edges[i],
      a = lookup.get(e.from)!,
      b = lookup.get(e.to)!;
    from[i] = a;
    to[i] = b;
    neighbors[a].push(b);
    neighbors[b].push(a);
  }
  const points: XY[] = Array.from({ length: n }, () => ({ x: 0, y: 0 })),
    seen = new Set<number>();
  let component = 0;
  for (let root = 0; root < n; root++) {
    if (seen.has(root)) continue;
    seen.add(root);
    points[root] = { x: component * 5, y: 0 };
    const queue = [root];
    for (let q = 0; q < queue.length; q++) {
      const a = queue[q],
        children = neighbors[a].filter((b) => !seen.has(b));
      children.forEach((b, j) => {
        seen.add(b);
        const angle =
          q === 0
            ? ((j + 0.25) * 2 * Math.PI) / Math.max(3, children.length)
            : ((j - (children.length - 1) / 2) * Math.PI) / 2 + q * 2.399963;
        points[b] = { x: points[a].x + Math.cos(angle), y: points[a].y + Math.sin(angle) };
        queue.push(b);
      });
    }
    component++;
  }
  // O(iterations * (nodes + edges)); deterministic local repulsion avoids quadratic work for hostile graphs.
  // Reuse binary64 accumulators; retain the exact arithmetic and traversal order.
  const dxs = new Float64Array(n),
    dys = new Float64Array(n),
    window = Math.min(16, n - 1);
  for (let pass = 0; pass < 120; pass++) {
    dxs.fill(0);
    dys.fill(0);
    for (let i = 0; i < from.length; i++) {
      const a = from[i],
        b = to[i],
        dx = points[b].x - points[a].x,
        dy = points[b].y - points[a].y,
        d = Math.hypot(dx, dy) || 1;
      const f = (d - 1) * 0.12;
      dxs[a] += (dx / d) * f;
      dys[a] += (dy / d) * f;
      dxs[b] -= (dx / d) * f;
      dys[b] -= (dy / d) * f;
    }
    for (let a = 0; a < n; a++)
      for (let offset = 1; offset <= window; offset++) {
        const b = (a + offset) % n,
          dx = points[a].x - points[b].x,
          dy = points[a].y - points[b].y,
          d = Math.hypot(dx, dy);
        if (d < 0.85) {
          const f = (0.85 - d) * 0.04;
          dxs[a] += (d ? dx / d : Math.cos(a)) * f;
          dys[a] += (d ? dy / d : Math.sin(a)) * f;
        }
      }
    points.forEach((p, i) => {
      p.x += dxs[i];
      p.y += dys[i];
    });
  }
  return normalize(points);
}
function normalize(points: XY[]): XY[] {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length,
    cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  const scale = Math.max(1e-9, ...points.map((p) => Math.hypot(p.x - cx, p.y - cy)));
  return points.map((p) => ({
    x: Math.round(((p.x - cx) / scale) * 0.78 * 1e6) / 1e6,
    y: Math.round(((p.y - cy) / scale) * 0.78 * 1e6) / 1e6,
  }));
}
/** Covariance eigensystem via fixed Jacobi sweeps. Largest component positive; sorted eigenvalues, axis-order tie break. */
export function projectCoordinates(source: LumenfoldSource): XY[] {
  if (source.nodes.some((n) => !n.position)) return layoutGraph(source);
  const xyz = source.nodes.map((n) => [n.position!.x, n.position!.y, n.position!.z]),
    mean = [0, 1, 2].map((k) => xyz.reduce((s, p) => s + p[k], 0) / xyz.length);
  const centered = xyz.map((p) => p.map((v, k) => v - mean[k])),
    a = Array.from({ length: 3 }, () => [0, 0, 0]),
    v = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
  centered.forEach((p) => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i][j] += (p[i] * p[j]) / xyz.length;
  });
  for (let sweep = 0; sweep < 16; sweep++)
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(a[p][q]) < 1e-12) continue;
      const theta = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]),
        c = Math.cos(theta),
        s = Math.sin(theta);
      const app = a[p][p],
        aqq = a[q][q],
        apq = a[p][q];
      a[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
      a[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
      a[p][q] = a[q][p] = 0;
      for (let k = 0; k < 3; k++) {
        if (k !== p && k !== q) {
          const kp = a[k][p],
            kq = a[k][q];
          a[k][p] = a[p][k] = c * kp - s * kq;
          a[k][q] = a[q][k] = s * kp + c * kq;
        }
        const vp = v[k][p],
          vq = v[k][q];
        v[k][p] = c * vp - s * vq;
        v[k][q] = s * vp + c * vq;
      }
    }
  const axes = [0, 1, 2]
    .sort((i, j) => a[j][j] - a[i][i] || i - j)
    .slice(0, 2)
    .map((i) => {
      const axis = v.map((row) => row[i]);
      let pivot = 0;
      for (let k = 1; k < 3; k++) if (Math.abs(axis[k]) > Math.abs(axis[pivot]) + 1e-12) pivot = k;
      return axis.map((x) => (axis[pivot] < 0 ? -x : x));
    });
  return normalize(
    centered.map((p) => ({
      x: p.reduce((s, x, k) => s + x * axes[0][k], 0),
      y: p.reduce((s, x, k) => s + x * axes[1][k], 0),
    })),
  );
}
export function compileSource(raw: LumenfoldSource): LumenfoldScene {
  const source = cloneSource(raw);
  const canonical = JSON.parse(canonicalSource(source)) as LumenfoldSource;
  source.nodes = canonical.nodes;
  source.edges = canonical.edges;
  const points = source.nodes.every((n) => n.position)
      ? projectCoordinates(source)
      : layoutGraph(source),
    lookup = new Map(source.nodes.map((n, i) => [n.id, i]));
  if (source.nodes.length + source.edges.length * 2 > SCENE_LIMITS.totalPoints)
    fail("Structure exceeds the vector point budget. Use a smaller structure.");
  const seed = parseInt(digestSource(source).slice(0, 8), 16),
    segments = 3 + (seed % 4),
    marks: VectorMark[] = [],
    groups = new Map<string, VectorMark>();
  const hues: Record<string, number> = {
    C: 40,
    N: 215,
    O: 350,
    S: 55,
    P: 28,
    F: 145,
    Cl: 145,
    Br: 25,
    I: 280,
  };
  const group = (key: string, hue: number, width: number, topology: "dots" | "segments") => {
    let mark = groups.get(key);
    if (!mark) {
      mark = {
        id: `bio-${groups.size}`,
        points: [],
        hue,
        width,
        opacity: topology === "dots" ? 0.95 : 0.6,
        segments,
        topology,
      };
      groups.set(key, mark);
    }
    return mark;
  };
  for (const e of source.edges) {
    const a = lookup.get(e.from)!,
      b = lookup.get(e.to)!;
    group(`bond-${e.order}`, 180 + e.order * 25, 0.003 + e.order * 0.0015, "segments").points.push(
      points[a],
      points[b],
    );
  }
  source.nodes.forEach((n, i) => {
    const hue = hues[n.element || ""] ?? seed % 360;
    group(`atom-${hue}`, hue, n.element === "C" ? 0.019 : 0.028, "dots").points.push(points[i]);
  });
  // Split grouped marks only at primitive boundaries, retaining every atom and bond.
  for (const g of groups.values())
    for (let start = 0; start < g.points.length; start += SCENE_LIMITS.pointsPerMark)
      marks.push({
        ...g,
        id: `bio-${marks.length}`,
        points: g.points.slice(start, start + SCENE_LIMITS.pointsPerMark),
      });
  if (marks.length > SCENE_LIMITS.marks) fail("Structure exceeds the vector mark budget.");
  const title = plainSourceText(source.provenance.label) || "BioGenesis";
  return sanitizeScene({
    schema: SCENE_SCHEMA,
    title,
    line: `${source.nodes.length} nodes · ${source.edges.length} connections · structural art`,
    presentation: { segments, mode: "prism", frozen: true, glow: 0.4, background: "#05090d" },
    layers: [
      {
        id: "bio-field",
        spec: {
          weave: source.kind === "protein" ? "pendulum" : "spiro",
          freq: 3 + (source.edges.length % 6),
          sweep: source.kind === "protein" ? 3 : 0.7,
          start: 0.5,
          drift: source.kind === "protein" ? 0.02 : 0.1,
          phase: 0,
          scale: 0.85,
          hue: seed % 360,
        },
        opacity: 0.13,
        visible: true,
      },
    ],
    marks,
    source: sourceMetadata(source),
  })!;
}
