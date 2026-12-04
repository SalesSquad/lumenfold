import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function validationVerdict(result) {
  if (result.error?.code === "ENOENT") return "unavailable";
  if (result.error || result.signal || result.status !== 0) return "failed";
  // A zero exit alone is insufficient: require the actual usdchecker success marker.
  const output = String(result.stdout ?? "") + "\n" + String(result.stderr ?? "");
  return /^\s*Success!\s*$/m.test(output) ? "passed" : "unconfirmed";
}

export function parseArgs(args) {
  if (!args.length) return "strict";
  if (args.length === 1 && args[0] === "--export-only") return "export-only";
  throw new Error("Usage: qualify-openusd.mjs [--export-only]");
}

function git(args) {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", timeout: 5000, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error("Git source verification failed");
  return result.stdout.trim();
}

function sourceIdentity() {
  const revision = git(["rev-parse", "HEAD"]);
  if (!/^[a-f0-9]{40}$/.test(revision) || git(["status", "--porcelain", "--untracked-files=no"]))
    throw new Error("Qualification requires a clean tracked checkout");
  return revision;
}

export async function qualify(mode, stage) {
  if (!["strict", "export-only"].includes(mode)) throw new Error("Invalid qualification mode");
  const sourceRevision = sourceIdentity();
  const { EXAMPLES, parseSmiles, parsePdb } = await import("../src/lib/biogenesis.ts");
  const { exportOpenUsd } = await import("../src/lib/openusd.ts");
  const collision = parseSmiles("CCCCC");
  collision.nodes.forEach((node, i) => { node.element = ["A-B", "A B", "A_B", "A_B_2", "__proto__"][i]; });
  const fixtures = [
    ["caffeine", parseSmiles(EXAMPLES.caffeine.input)],
    ["aspirin", parseSmiles(EXAMPLES.aspirin.input)],
    ["backbone", parsePdb(EXAMPLES.backbone.input)],
    ["identifier-collision", collision],
  ];
  const dir = stage ?? mkdtempSync(join(tmpdir(), "lumenfold-usd-"));
  const results = [];
  try {
    for (const [id, source] of fixtures) {
      const artifact = exportOpenUsd(source);
      const path = join(dir, id + ".usda");
      const bytes = Buffer.from(artifact.text, "utf8");
      writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
      const readback = readFileSync(path);
      if (readback.length !== artifact.bytes || hash(readback) !== hash(bytes))
        throw new Error("Artifact readback mismatch");
      const validation = mode === "strict"
        ? validationVerdict(spawnSync("usdchecker", ["--strict", path], {
            encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024,
          }))
        : "not-run";
      results.push({ fixture: id, bytes: readback.length, sha256: hash(readback),
        structuralDigest: artifact.structuralDigest, positionMethod: artifact.positionMethod, validation });
    }
  } finally {
    if (!stage) rmSync(dir, { recursive: true, force: true });
  }
  if (sourceIdentity() !== sourceRevision) throw new Error("Source revision changed during qualification");
  const version = mode === "strict"
    ? spawnSync("usdchecker", ["--version"], { encoding: "utf8", timeout: 5000, maxBuffer: 16384 })
    : null;
  const toolVersion = version?.status === 0 && !version.error
    ? String(version.stdout).trim().slice(0, 120) || null : null;
  return { schema: "lumenfold.openusd-qualification/v1", sourceRevision, mode,
    fixtureClass: "built-in-public-and-synthetic", platform: process.platform, architecture: process.arch,
    nodeVersion: process.version, validator: mode === "strict" ? "usdchecker --strict" : null,
    validatorVersion: toolVersion, results,
    outcome: mode === "export-only" ? "export-only" : results.every(r => r.validation === "passed") ? "passed" : "failed" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const receipt = await qualify(parseArgs(process.argv.slice(2)));
    console.log(JSON.stringify(receipt, null, 2));
    if (receipt.outcome === "failed") process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Qualification failed");
    process.exitCode = 1;
  }
}
