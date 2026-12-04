import { layoutGraph } from "./biogenesis.ts";
import {
  cloneSource,
  plainSourceText,
  sourceMetadata,
  type LumenfoldSource,
  type SourceNode,
} from "./source.ts";

export const OPENUSD_EXPORT_VERSION = "1.0.0";
export const OPENUSD_MAX_BYTES = 4 * 1024 * 1024;
export type OpenUsdPositionMethod = "source-3d-centered" | "deterministic-graph-layout-2d";
export type OpenUsdArtifact = {
  text: string;
  filename: string;
  bytes: number;
  structuralDigest: string;
  positionMethod: OpenUsdPositionMethod;
};
export type CenterCoordinates = (values: Float64Array) => Float64Array;
export type OpenUsdOptions = { maxBytes?: number; centerCoordinates?: CenterCoordinates };

type Vec3 = { x: number; y: number; z: number };
type AtomStyle = { radius: number; color: [number, number, number] };

const ATOM_STYLES: Record<string, AtomStyle> = {
  H: { radius: 0.31, color: [0.95, 0.95, 0.95] },
  C: { radius: 0.76, color: [0.24, 0.27, 0.31] },
  N: { radius: 0.71, color: [0.17, 0.35, 0.9] },
  O: { radius: 0.66, color: [0.88, 0.16, 0.18] },
  F: { radius: 0.57, color: [0.3, 0.82, 0.34] },
  P: { radius: 1.07, color: [1, 0.48, 0.08] },
  S: { radius: 1.05, color: [0.96, 0.82, 0.12] },
  Cl: { radius: 1.02, color: [0.2, 0.75, 0.25] },
  Br: { radius: 1.2, color: [0.58, 0.12, 0.08] },
  I: { radius: 1.39, color: [0.52, 0.18, 0.68] },
};
const FALLBACK_STYLE: AtomStyle = { radius: 0.8, color: [0.72, 0.45, 0.82] };

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const cleanZero = (value: number) => (Math.abs(value) < 0.0000005 ? 0 : value);
function formatNumber(value: number): string {
  if (!Number.isFinite(value)) throw new TypeError("OpenUSD coordinates must be finite.");
  const fixed = cleanZero(value)
    .toFixed(6)
    .replace(/\.?(?:0+)$/, "");
  return fixed === "-0" || fixed === "" ? "0" : fixed;
}
const tuple = (point: Vec3) =>
  `(${formatNumber(point.x)}, ${formatNumber(point.y)}, ${formatNumber(point.z)})`;
const colorTuple = (value: [number, number, number]) =>
  `(${formatNumber(value[0])}, ${formatNumber(value[1])}, ${formatNumber(value[2])})`;
const quoted = (value: string) => JSON.stringify(plainSourceText(value, 240));
function identifier(value: string): string {
  const safe = value
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/_+/g, "_");
  const bounded = safe.slice(0, 48) || "Unknown";
  return /^[A-Za-z_]/.test(bounded) ? bounded : `_${bounded}`;
}
function elementOf(node: SourceNode): string {
  const raw = plainSourceText(node.element, 12) || "X";
  return raw.length === 1 ? raw.toUpperCase() : raw[0].toUpperCase() + raw.slice(1).toLowerCase();
}
const styleFor = (element: string): AtomStyle =>
  Object.hasOwn(ATOM_STYLES, element) ? ATOM_STYLES[element] : FALLBACK_STYLE;

// Reserve every natural name first, so generated suffixes cannot steal a name
// belonging to another group. Sorted input makes allocation independent of node order.
function uniqueElementNames(elements: string[]): Map<string, string> {
  const ordered = [...elements].sort(compare);
  const reserved = new Set(ordered.map(identifier));
  const used = new Set<string>();
  const names = new Map<string, string>();
  for (const element of ordered) {
    const base = identifier(element);
    let name = base;
    let suffix = 2;
    if (used.has(name)) {
      do {
        name = `${base}_${suffix++}`;
      } while (reserved.has(name) || used.has(name));
    }
    used.add(name);
    names.set(element, name);
  }
  return names;
}
function canonical(source: LumenfoldSource): LumenfoldSource {
  const copy = cloneSource(source);
  copy.nodes.sort((a, b) => compare(a.id, b.id));
  copy.edges = copy.edges
    .map((edge) =>
      edge.from < edge.to ? edge : { from: edge.to, to: edge.from, order: edge.order },
    )
    .sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to) || a.order - b.order);
  return copy;
}
function sourcePositions(source: LumenfoldSource, backend?: CenterCoordinates): {
  positions: Vec3[];
  method: OpenUsdPositionMethod;
} {
  if (source.nodes.every((node) => node.position)) {
    const center = source.nodes.reduce(
      (sum, node) => ({
        x: sum.x + node.position!.x,
        y: sum.y + node.position!.y,
        z: sum.z + node.position!.z,
      }),
      { x: 0, y: 0, z: 0 },
    );
    center.x /= source.nodes.length;
    center.y /= source.nodes.length;
    center.z /= source.nodes.length;
    const reference = source.nodes.map((node) => ({
      x: cleanZero(node.position!.x - center.x),
      y: cleanZero(node.position!.y - center.y),
      z: cleanZero(node.position!.z - center.z),
    }));
    // Until independently qualified for all platforms, require exact reference parity.
    // The fallback preserves existing USDA bytes even if a cached module is stale.
    if (backend) {
      try {
        const input = Float64Array.from(source.nodes.flatMap(({ position: p }) => [p!.x, p!.y, p!.z]));
        const result = backend(input);
        if (result instanceof Float64Array && result.length === input.length &&
            reference.every((p, i) => p.x === result[3*i] && p.y === result[3*i+1] && p.z === result[3*i+2])) {
          return {
            method: "source-3d-centered",
            positions: reference.map((_, i) => ({ x: result[3*i], y: result[3*i+1], z: result[3*i+2] })),
          };
        }
      } catch { /* Use the reference for unavailable or malformed backend results. */ }
    }
    return { method: "source-3d-centered", positions: reference };
  }
  const layout = layoutGraph(source);
  const scale = Math.max(4, Math.sqrt(source.nodes.length) * 1.5);
  return {
    method: "deterministic-graph-layout-2d",
    positions: layout.map((point) => ({ x: point.x * scale, y: point.y * scale, z: 0 })),
  };
}
function extent(points: Vec3[], padding: number): [Vec3, Vec3] {
  if (!points.length)
    return [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
    ];
  const low = { ...points[0] },
    high = { ...points[0] };
  for (const point of points.slice(1)) {
    low.x = Math.min(low.x, point.x);
    low.y = Math.min(low.y, point.y);
    low.z = Math.min(low.z, point.z);
    high.x = Math.max(high.x, point.x);
    high.y = Math.max(high.y, point.y);
    high.z = Math.max(high.z, point.z);
  }
  return [
    { x: low.x - padding, y: low.y - padding, z: low.z - padding },
    { x: high.x + padding, y: high.y + padding, z: high.z + padding },
  ];
}
const usdArray = (values: string[], indent = "        ") =>
  values.length ? `[\n${indent}${values.join(`,\n${indent}`)}\n${indent.slice(0, -4)}]` : "[]";
const bondWidth = (order: number) => 0.1 + order * 0.045;
function safeFilename(label: string, digest: string): string {
  const slug = plainSourceText(label, 80)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `lumenfold-${slug || "biogenesis"}-${digest}.usda`;
}

/** Deterministic source-bound OpenUSD authoring. This writes an inspectable USDA
 * artifact; it does not claim that Omniverse, a GPU renderer, or a scientific
 * simulation has executed. */
export function exportOpenUsd(raw: LumenfoldSource, options: OpenUsdOptions = {}): OpenUsdArtifact {
  const maxBytes = options.maxBytes ?? OPENUSD_MAX_BYTES;
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > OPENUSD_MAX_BYTES)
    throw new RangeError("Invalid OpenUSD byte budget.");
  const source = canonical(raw),
    metadata = sourceMetadata(source),
    digest = metadata.structuralDigest,
    { positions, method } = sourcePositions(source, options.centerCoordinates),
    lookup = new Map(source.nodes.map((node, index) => [node.id, index])),
    groups = new Map<string, { nodes: SourceNode[]; positions: Vec3[] }>();
  source.nodes.forEach((node, index) => {
    const element = elementOf(node),
      group = groups.get(element) ?? { nodes: [], positions: [] };
    group.nodes.push(node);
    group.positions.push(positions[index]);
    groups.set(element, group);
  });

  const prototypes: string[] = [],
    instancers: string[] = [];
  const names = uniqueElementNames([...groups.keys()]);
  for (const [element, group] of [...groups.entries()].sort(([a], [b]) => compare(a, b))) {
    const name = names.get(element)!,
      style = styleFor(element),
      [low, high] = extent(group.positions, style.radius);
    prototypes.push(
      `        def Sphere "Atom_${name}"\n        {\n            double radius = ${formatNumber(style.radius)}\n            float3[] extent = [${tuple({ x: -style.radius, y: -style.radius, z: -style.radius })}, ${tuple({ x: style.radius, y: style.radius, z: style.radius })}]\n            color3f[] primvars:displayColor = [${colorTuple(style.color)}] (\n                interpolation = "constant"\n            )\n        }`,
    );
    instancers.push(
      `    def PointInstancer "Atoms_${name}"\n    {\n        rel prototypes = [</LumenfoldBioGenesis/Prototypes/Atom_${name}>]\n        int[] protoIndices = [${group.positions.map(() => "0").join(", ")}]\n        point3f[] positions = ${usdArray(group.positions.map(tuple), "            ")}\n        float3[] extent = [${tuple(low)}, ${tuple(high)}]\n        custom string lumenfold:element = ${quoted(element)}\n        custom int lumenfold:instanceCount = ${group.positions.length}\n    }`,
    );
  }

  const bondPoints: Vec3[] = [],
    bondOrders: string[] = [],
    widths: string[] = [];
  for (const edge of source.edges) {
    const from = lookup.get(edge.from),
      to = lookup.get(edge.to);
    if (from === undefined || to === undefined)
      throw new TypeError("OpenUSD edge reference missing.");
    bondPoints.push(positions[from], positions[to]);
    bondOrders.push(formatNumber(edge.order));
    widths.push(formatNumber(bondWidth(edge.order)));
  }
  const [bondLow, bondHigh] = extent(
    bondPoints,
    source.edges.length ? Math.max(...source.edges.map((edge) => bondWidth(edge.order))) : 0,
  );
  const bonds = source.edges.length
    ? `\n    def BasisCurves "Bonds"\n    {\n        uniform token type = "linear"\n        uniform token wrap = "nonperiodic"\n        int[] curveVertexCounts = [${source.edges.map(() => "2").join(", ")}]\n        point3f[] points = ${usdArray(bondPoints.map(tuple), "            ")}\n        float[] widths = [${widths.join(", ")}] (\n            interpolation = "uniform"\n        )\n        float[] primvars:lumenfold:bondOrder = [${bondOrders.join(", ")}] (\n            interpolation = "uniform"\n        )\n        color3f[] primvars:displayColor = [(0.56, 0.68, 0.9)] (\n            interpolation = "constant"\n        )\n        float3[] extent = [${tuple(bondLow)}, ${tuple(bondHigh)}]\n        custom int lumenfold:bondCount = ${source.edges.length}\n    }\n`
    : "\n";

  const text = `#usda 1.0\n(\n    defaultPrim = "LumenfoldBioGenesis"\n    metersPerUnit = 1e-10\n    upAxis = "Y"\n)\n\ndef Xform "LumenfoldBioGenesis" (\n    kind = "component"\n)\n{\n    custom string lumenfold:exportVersion = "${OPENUSD_EXPORT_VERSION}"\n    custom string lumenfold:sourceKind = ${quoted(metadata.kind)}\n    custom string lumenfold:structuralDigest = ${quoted(metadata.structuralDigest)}\n    custom string lumenfold:inputDigest = ${quoted(metadata.inputDigest)}\n    custom string lumenfold:provider = ${quoted(metadata.provider)}\n    custom string lumenfold:model = ${quoted(metadata.model)}\n    custom string lumenfold:method = ${quoted(metadata.method)}\n    custom string lumenfold:sourceVersion = ${quoted(metadata.version)}\n    custom string lumenfold:positionMethod = ${quoted(method)}\n    custom int lumenfold:nodeCount = ${metadata.nodeCount}\n    custom int lumenfold:edgeCount = ${metadata.edgeCount}\n\n    def Scope "Prototypes"\n    {\n${prototypes.join("\n\n")}\n    }\n\n${instancers.join("\n\n")}${bonds}}\n`;
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > maxBytes) throw new RangeError("OpenUSD artifact exceeds the byte budget.");
  return {
    text,
    filename: safeFilename(metadata.label, digest),
    bytes,
    structuralDigest: digest,
    positionMethod: method,
  };
}
