import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseSmiles } from "../src/lib/biogenesis.ts";
import { exportOpenUsd } from "../src/lib/openusd.ts";
import { SOURCE_LIMITS, cloneSource } from "../src/lib/source.ts";

export function largeFixtures() {
  const n = SOURCE_LIMITS.nodes;
  const chain = parseSmiles("C".repeat(n));
  const graph = cloneSource(chain);
  graph.edges = [];
  for (let i = 0; i < n; i++)
    for (const offset of [1, 17])
      graph.edges.push({ from: graph.nodes[i].id, to: graph.nodes[(i + offset) % n].id, order: 1 });
  const coordinates = cloneSource(graph);
  coordinates.nodes.forEach((node, i) => {
    node.position = { x: i % 64, y: Math.floor(i / 64), z: i % 7 };
  });
  const disconnected = cloneSource(chain);
  disconnected.edges = [];
  return [["chain", chain], ["two-neighbor-ring", graph],
    ["coordinates", coordinates], ["disconnected", disconnected]];
}
const hash = (s) => createHash("sha256").update(s).digest("hex");
function identity(dir) {
  function git(args) {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", timeout: 5000 });
    if (r.error || r.status !== 0) throw new Error("Git identity unavailable");
    return r.stdout.trim();
  }
  if (git(["status", "--porcelain", "--untracked-files=no"])) throw new Error("Dirty tracked checkout");
  return git(["rev-parse", "HEAD"]);
}
function median(values) { return [...values].sort((a,b) => a-b)[Math.floor(values.length/2)]; }

async function run(baseline) {
  const root = resolve(import.meta.dirname, "..");
  const sourceRevision = identity(root);
  const baseRevision = identity(baseline);
  const old = await import(pathToFileURL(resolve(baseline, "src/lib/openusd.ts")).href);
  const rows = [];
  for (const [fixture, input] of largeFixtures()) {
    const a = old.exportOpenUsd(input), b = exportOpenUsd(input);
    if (a.text !== b.text || a.bytes !== b.bytes || a.structuralDigest !== b.structuralDigest)
      throw new Error("Artifact parity failed: " + fixture);
    const times = [[], []];
    const functions = [old.exportOpenUsd, exportOpenUsd];
    // Warmup above, alternating execution order reduces systematic ordering bias.
    for (let i = 0; i < 5; i++)
      for (const k of i % 2 ? [1,0] : [0,1]) {
        const t = performance.now();
        const result = functions[k](input);
        times[k].push(performance.now()-t);
        if (result.text !== a.text) throw new Error("Non-deterministic export: " + fixture);
      }
    rows.push({ fixture, nodes: input.nodes.length, edges: input.edges.length,
      bytes: b.bytes, sha256: hash(b.text), baselineMs: median(times[0]), candidateMs: median(times[1]),
      baselineSamplesMs: times[0], candidateSamplesMs: times[1] });
  }
  if (identity(root) !== sourceRevision || identity(baseline) !== baseRevision) throw new Error("Revision changed");
  console.log(JSON.stringify({ schema: "lumenfold.openusd-performance/v1", sourceRevision, baseRevision,
    platform: process.platform, architecture: process.arch, node: process.version,
    fixtureClass: "synthetic", rows }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) throw new Error("Usage: node --experimental-strip-types scripts/benchmark-openusd.mjs <clean-baseline-checkout>");
  await run(resolve(process.argv[2]));
}
