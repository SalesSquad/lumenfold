import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { qualify, validationVerdict } from "./qualify-openusd.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hash = data => createHash("sha256").update(data).digest("hex");
export function consumerReceipt(result, expected) {
  if (result.error || result.signal || result.status !== 0) throw new Error("Blender consumer failed: "+String(result.stderr ?? "").slice(-1600));
  const rows = String(result.stdout ?? "").split(/\r?\n/).filter(s=>s.startsWith("LUMENFOLD_CONSUMER="));
  if (rows.length!==1) throw new Error("Missing or duplicate consumer receipt");
  const row=JSON.parse(rows[0].slice("LUMENFOLD_CONSUMER=".length));
  if (row.schema!=="lumenfold.blender-consumer/v1" || row.sha256!==expected.sha256 ||
      typeof row.blender!=="string" || !row.blender || typeof row.openusd!=="string" || !row.openusd ||
      row.atoms!==expected.atoms || row.bonds!==expected.bonds ||
      !Number.isInteger(row.prototypes) || row.prototypes<1 || row.prototypes>row.atoms ||
      row.localGeometryVerified!==true || row.unitConversionApplied!==false ||
      row.rendered!==false || row.scientificProof!==false) throw new Error("Consumer evidence mismatch");
  return row;
}
export async function qualifyBlender(blender) {
  const stage=mkdtempSync(join(tmpdir(),"lumenfold-blender-"));
  try {
    const receipt=await qualify("strict",stage);
    if(receipt.outcome!=="passed") throw new Error("Producer validation failed");
    const { EXAMPLES,parseSmiles,parsePdb }=await import("../src/lib/biogenesis.ts");
    const { exportOpenUsd }=await import("../src/lib/openusd.ts");
    const { largeFixtures }=await import("../src/lib/openusd-scale-fixtures.ts");
    const sources=new Map([["caffeine",parseSmiles(EXAMPLES.caffeine.input)],["aspirin",parseSmiles(EXAMPLES.aspirin.input)],
      ["backbone",parsePdb(EXAMPLES.backbone.input)],["identifier-collision",parseSmiles("CCCCC")]]);
    const max=largeFixtures().find(([name])=>name==="coordinates")[1];
    sources.set("large-coordinates",max);
    const artifact=exportOpenUsd(max), bytes=Buffer.from(artifact.text);
    const maxPath=join(stage,"large-coordinates.usda");
    writeFileSync(maxPath,bytes,{flag:"wx",mode:0o600});
    const maxSha=hash(bytes);
    if(hash(readFileSync(maxPath))!==maxSha || validationVerdict(spawnSync("usdchecker",["--strict",maxPath],{encoding:"utf8",timeout:30000,maxBuffer:1024*1024}))!=="passed")
      throw new Error("Large fixture validation failed");
    const fixtures=[...receipt.results,{fixture:"large-coordinates",sha256:maxSha}];
    const results=[];
    for(const f of fixtures) {
      const source=sources.get(f.fixture);
      const path=join(stage,f.fixture+".usda");
      const expected={sha256:f.sha256,atoms:source.nodes.length,bonds:source.edges.length};
      const run=spawnSync(blender,["-b","--factory-startup","--disable-autoexec","--python-exit-code","1","--python",join(ROOT,"scripts/inspect-blender-openusd.py"),"--",path,f.sha256],
        {encoding:"utf8",timeout:120000,maxBuffer:1024*1024});
      const row=consumerReceipt(run,expected);
      if(hash(readFileSync(path))!==f.sha256) throw new Error("Consumer mutated source");
      results.push({fixture:f.fixture,...row});
    }
    const replay=await qualify("export-only");
    if(replay.sourceRevision!==receipt.sourceRevision || replay.results.some((r,i)=>r.sha256!==receipt.results[i].sha256)) throw new Error("Source revision or artifacts changed");
    return {schema:"lumenfold.openusd-interoperability/v1",sourceRevision:receipt.sourceRevision,
      fixtureClass:"built-in-public-and-synthetic",results, outcome:"passed",omniverseExecuted:false,worldEngineExecuted:false};
  } finally {rmSync(stage,{recursive:true,force:true});}
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if(process.argv.length!==3) throw new Error("Usage: qualify-blender-openusd.mjs /path/to/blender");
    console.log(JSON.stringify(await qualifyBlender(process.argv[2]),null,2));
  }catch(error){console.error(error instanceof Error?error.message:"Consumer qualification failed");process.exitCode=1;}
}
