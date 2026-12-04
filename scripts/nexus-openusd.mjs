import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, lstatSync, realpathSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { qualify } from "./qualify-openusd.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BRIDGE_REVISION = "ed02120de9d126f124dcc0aec843767a07c7b4f8";
export const BRIDGE_BLOB = "563ded54cb7d55926aa6c5c47d496295c898f2b9";
const FIXTURES = ["caffeine", "aspirin", "backbone", "identifier-collision"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const isDigest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function requireThat(condition, message) { if (!condition) throw new Error(message); }

export function gitBlobHash(bytes) {
  return createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
}
function run(command, args) {
  const r = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", timeout: 120000, maxBuffer: 1024*1024 });
  if (r.error || r.status !== 0) throw new Error(command + " failed: " + String(r.stderr ?? "").slice(0, 1000));
  return r.stdout.trim();
}
function revision() {
  const rev = run("git", ["rev-parse", "HEAD"]);
  requireThat(/^[a-f0-9]{40}$/.test(rev) && !run("git", ["status","--porcelain","--untracked-files=no"]), "Clean tracked checkout required");
  return rev;
}
function identity(source) {
  return { kind: "evidence", repository: "SalesSquad/lumenfold", source_sha: source,
    target: "any", label: "openusd-qualification-v1", lock_sha256: sha(readFileSync(join(ROOT, "package-lock.json"))) };
}
function bridgeArgs(ident) {
  return Object.entries(ident).flatMap(([key,value]) => ["--"+key.replaceAll("_","-"),value]);
}
function bridgeSnapshot(path, work) {
  const bytes = readFileSync(path);
  requireThat(gitBlobHash(bytes) === BRIDGE_BLOB, "Nexus bridge source pin mismatch");
  const dest = join(work, "artifact_bridge.py");
  writeFileSync(dest, bytes, { flag: "wx", mode: 0o600 });
  return dest;
}
function callBridge(path, operation, args) {
  return JSON.parse(run("python3", ["-I", path, operation, ...args]));
}

export function verifyEvidence(payload, receipt, reference, source) {
  const expectedFiles = [...FIXTURES.map(id=>id+".usda"),"qualification.json"].sort();
  requireThat(JSON.stringify(readdirSync(payload).sort()) === JSON.stringify(expectedFiles), "Unexpected evidence members");
  requireThat(receipt?.schema === "lumenfold.openusd-qualification/v1" &&
    receipt.sourceRevision === source && receipt.mode === "strict" &&
    receipt.fixtureClass === "built-in-public-and-synthetic" && receipt.outcome === "passed" &&
    receipt.validator === "usdchecker --strict" && receipt.results?.length === FIXTURES.length &&
    reference.sourceRevision === source && reference.results?.length === FIXTURES.length,
    "Strict source-bound qualification receipt required");
  for (const id of FIXTURES) {
    const rows = receipt.results.filter(row => row.fixture === id);
    const refs = reference.results.filter(row => row.fixture === id);
    requireThat(rows.length === 1 && refs.length === 1, "Missing or duplicate fixture");
    const row = rows[0], ref = refs[0], path = join(payload, id+".usda");
    const info = lstatSync(path);
    requireThat(info.isFile() && !info.isSymbolicLink() && info.size > 0 && info.size <= 4*1024*1024, "Invalid evidence file");
    requireThat(row.validation === "passed" && isDigest(row.sha256) &&
      row.bytes === info.size && row.sha256 === sha(readFileSync(path)) &&
      row.sha256 === ref.sha256 && row.bytes === ref.bytes &&
      row.structuralDigest === ref.structuralDigest && row.positionMethod === ref.positionMethod,
      "Evidence digest or replay mismatch: " + id);
  }
  return { fixtures: FIXTURES.length, replayVerified: true, producerValidationReported: true, receiverValidationRun: false };
}

export async function handoff(operation, bridgePath, archivePath, expectedSha, receiveParent) {
  requireThat(operation === "pack" || operation === "receive", "Unknown operation");
  const source = revision(), ident = identity(source);
  const archive = resolve(archivePath);
  const work = mkdtempSync(join(tmpdir(), "lumenfold-nexus-"));
  try {
    const bridge = bridgeSnapshot(bridgePath, work);
    if (operation === "pack") {
      const stage = mkdtempSync(join(work, "stage-"));
      const receipt = await qualify("strict", stage);
      requireThat(receipt.outcome === "passed", "Strict validation did not pass; archive not published");
      writeFileSync(join(stage, "qualification.json"), JSON.stringify(receipt,null,2)+"\n", {flag:"wx",mode:0o600});
      verifyEvidence(stage, receipt, await qualify("export-only"), source);
      requireThat(revision() === source, "Source revision changed");
      const packed = callBridge(bridge, "pack", [...bridgeArgs(ident), "--root",stage,"--archive",archive]);
      requireThat(isDigest(packed.archive_sha256) && sha(readFileSync(archive)) === packed.archive_sha256, "Archive readback mismatch");
      return { operation, bridgeRevision: BRIDGE_REVISION, ...packed, transport: "not-run" };
    }
    requireThat(isDigest(expectedSha), "Independent producer archive SHA-256 required");
    requireThat(typeof receiveParent === "string", "Receiver parent required");
    const received = callBridge(bridge, "receive", [...bridgeArgs(ident),"--root",realpathSync(receiveParent),"--archive",archive,"--archive-sha256",expectedSha]);
    const payload = received.payload_root;
    try {
      requireThat(received.readback_verified === true && received.archive_sha256 === expectedSha, "Bridge receipt mismatch");
      const path = join(payload,"qualification.json");
      requireThat(lstatSync(path).isFile() && lstatSync(path).size <= 64*1024, "Qualification receipt bound");
      const receipt = JSON.parse(readFileSync(path,"utf8"));
      const evidence = verifyEvidence(payload, receipt, await qualify("export-only"), source);
      requireThat(revision() === source, "Source revision changed");
      return { operation, bridgeRevision: BRIDGE_REVISION, bridgeReceipt: received, ...evidence, transport: "not-asserted" };
    } catch (error) {
      // Only remove the fresh task-owned directory returned by the pinned bridge.
      rmSync(dirname(payload), {recursive:true,force:true});
      throw error;
    }
  } finally { rmSync(work,{recursive:true,force:true}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [operation, bridge, archive, digest, parent, ...extra] = process.argv.slice(2);
  try {
    requireThat(extra.length === 0 && bridge && archive &&
      ((operation === "pack" && !digest && !parent) || (operation === "receive" && digest && parent)),
      "Usage: nexus-openusd.mjs pack BRIDGE ARCHIVE | receive BRIDGE ARCHIVE PRODUCER_SHA256 RECEIVER_PARENT");
    console.log(JSON.stringify(await handoff(operation,bridge,archive,digest,parent),null,2));
  } catch (error) { console.error(error instanceof Error ? error.message : "Handoff failed"); process.exitCode = 1; }
}
