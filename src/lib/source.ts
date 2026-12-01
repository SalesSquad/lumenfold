import { hashText } from "./hash.ts";
export const SOURCE_SCHEMA = "lumenfold.source/v1" as const;
export const SOURCE_LIMITS = {
  nodes: 4096,
  edges: 8192,
  coordinate: 1e6,
  input: 1_000_000,
} as const;
export const SOURCE_KINDS = [
  "molecule",
  "protein",
  "pose",
  "generic-graph",
  "point-cloud",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type SourceNode = {
  id: string;
  label: string;
  element?: string;
  residue?: string;
  chain?: string;
  residueNumber?: number;
  position?: { x: number; y: number; z: number };
};
export type SourceEdge = { from: string; to: string; order: number };
export type SourceProvenance = {
  label: string;
  provider: string;
  model: string;
  inputDigest: string;
  method: string;
  version: string;
};
export type LumenfoldSource = {
  schema: typeof SOURCE_SCHEMA;
  kind: SourceKind;
  nodes: SourceNode[];
  edges: SourceEdge[];
  provenance: SourceProvenance;
};
export type SourceMetadata = SourceProvenance & {
  kind: SourceKind;
  structuralDigest: string;
  nodeCount: number;
  edgeCount: number;
};
const obj = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const keysOnly = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k));
const textFields = (o: Record<string, unknown>, keys: string[]) =>
  keys.every((k) => typeof o[k] === "string" && (o[k] as string).length <= 240);
export const plainSourceText = (v: unknown, max = 80): string =>
  typeof v === "string"
    ? v
        .replace(/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
        .replace(/\s+/gu, " ")
        .trim()
        .slice(0, max)
    : "";
const idOK = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const digestOK = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{16}$/.test(v);
const integer = (v: unknown, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= hi;
const PROVENANCE_KEYS = ["label", "provider", "model", "inputDigest", "method", "version"];
function provenance(raw: unknown): SourceProvenance | null {
  const p = obj(raw);
  if (
    !textFields(p, ["label", "provider", "model", "method", "version"]) ||
    !digestOK(p.inputDigest)
  )
    return null;
  return {
    label: plainSourceText(p.label),
    provider: plainSourceText(p.provider),
    model: plainSourceText(p.model),
    inputDigest: p.inputDigest,
    method: plainSourceText(p.method),
    version: plainSourceText(p.version, 32),
  };
}
export function sanitizeSourceMetadata(raw: unknown): SourceMetadata | null {
  const s = obj(raw),
    p = provenance(s);
  if (
    !keysOnly(s, [...PROVENANCE_KEYS, "kind", "nodeCount", "edgeCount", "structuralDigest"]) ||
    !digestOK(s.structuralDigest) ||
    !p ||
    !SOURCE_KINDS.includes(s.kind as SourceKind) ||
    !integer(s.nodeCount, SOURCE_LIMITS.nodes) ||
    !integer(s.edgeCount, SOURCE_LIMITS.edges)
  )
    return null;
  return {
    kind: s.kind as SourceKind,
    ...p,
    structuralDigest: s.structuralDigest,
    nodeCount: s.nodeCount,
    edgeCount: s.edgeCount,
  };
}
/** Reject unknown fields, malformed types, references and bounds; sanitize display text. */
export function sanitizeSource(raw: unknown): LumenfoldSource | null {
  const s = obj(raw),
    p = provenance(s.provenance);
  if (
    !keysOnly(s, ["schema", "kind", "nodes", "edges", "provenance"]) ||
    !keysOnly(obj(s.provenance), PROVENANCE_KEYS) ||
    s.schema !== SOURCE_SCHEMA ||
    !SOURCE_KINDS.includes(s.kind as SourceKind) ||
    !p ||
    !Array.isArray(s.nodes) ||
    !Array.isArray(s.edges) ||
    !s.nodes.length ||
    s.nodes.length > SOURCE_LIMITS.nodes ||
    s.edges.length > SOURCE_LIMITS.edges
  )
    return null;
  const ids = new Set<string>(),
    nodes: SourceNode[] = [],
    edges: SourceEdge[] = [],
    pairs = new Set<string>();
  for (const rawNode of s.nodes) {
    const n = obj(rawNode);
    if (
      !keysOnly(n, ["id", "label", "element", "residue", "chain", "residueNumber", "position"]) ||
      !textFields(n, ["label"]) ||
      !["element", "residue", "chain"].every(
        (k) => n[k] === undefined || (typeof n[k] === "string" && (n[k] as string).length <= 12),
      ) ||
      !idOK(n.id) ||
      ids.has(n.id)
    )
      return null;
    ids.add(n.id);
    const node: SourceNode = { id: n.id, label: plainSourceText(n.label) };
    for (const key of ["element", "residue", "chain"] as const)
      if (n[key] !== undefined) node[key] = plainSourceText(n[key], 12);
    if (n.residueNumber !== undefined) {
      if (
        typeof n.residueNumber !== "number" ||
        !Number.isInteger(n.residueNumber) ||
        Math.abs(n.residueNumber) > 999999
      )
        return null;
      node.residueNumber = n.residueNumber;
    }
    if (n.position !== undefined) {
      const pos = obj(n.position);
      if (
        !keysOnly(pos, ["x", "y", "z"]) ||
        !["x", "y", "z"].every(
          (k) =>
            typeof pos[k] === "number" &&
            Number.isFinite(pos[k]) &&
            Math.abs(pos[k] as number) <= SOURCE_LIMITS.coordinate,
        )
      )
        return null;
      node.position = { x: pos.x as number, y: pos.y as number, z: pos.z as number };
    }
    nodes.push(node);
  }
  for (const rawEdge of s.edges) {
    const e = obj(rawEdge);
    if (
      !keysOnly(e, ["from", "to", "order"]) ||
      !idOK(e.from) ||
      !idOK(e.to) ||
      !ids.has(e.from) ||
      !ids.has(e.to) ||
      e.from === e.to ||
      ![1, 1.5, 2, 3].includes(e.order as number)
    )
      return null;
    const key = [e.from, e.to].sort().join(":");
    if (pairs.has(key)) return null;
    pairs.add(key);
    edges.push({ from: e.from, to: e.to, order: e.order as number });
  }
  return { schema: SOURCE_SCHEMA, kind: s.kind as SourceKind, nodes, edges, provenance: p };
}
export function cloneSource(source: LumenfoldSource): LumenfoldSource {
  const copy = sanitizeSource(source);
  if (!copy) throw new TypeError("Invalid source");
  return copy;
}
/** Structural identity excludes ALL provenance. IDs remain semantic; order of
 * nodes, edges and undirected endpoints is canonicalized with code-unit sorting.
 * This is a graph identity, not a canonical chemical equivalence algorithm. */
export function canonicalSource(source: LumenfoldSource): string {
  const s = cloneSource(source),
    compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const nodes = s.nodes.sort((a, b) => compare(a.id, b.id));
  const edges = s.edges
    .map((e) => (e.from < e.to ? e : { from: e.to, to: e.from, order: e.order }))
    .sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to));
  return JSON.stringify({ schema: s.schema, kind: s.kind, nodes, edges });
}
export function digestSource(source: LumenfoldSource): string {
  return hashText(canonicalSource(source));
}
export function sourceMetadata(source: LumenfoldSource): SourceMetadata {
  const s = cloneSource(source);
  return {
    kind: s.kind,
    ...s.provenance,
    structuralDigest: digestSource(s),
    nodeCount: s.nodes.length,
    edgeCount: s.edges.length,
  };
}
