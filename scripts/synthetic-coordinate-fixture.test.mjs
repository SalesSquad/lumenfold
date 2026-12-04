import {createHash} from "node:crypto"
import {readFile,mkdtemp,cp,appendFile,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {resolve} from "node:path"
import {fileURLToPath} from "node:url"
import assert from "node:assert/strict"
import test from "node:test"
import {seal,makeFixture,validateManifest,verifyReplay} from "./synthetic-coordinate-fixture.mjs"

// Immutable source-owned snapshot; makeFixture still verifies each original Git blob.
const owner=process.env.LUMENFOLD_PINNED_OWNER ?? fileURLToPath(new URL("../fixtures/art-coordinate-source-v1/",import.meta.url))
const known = JSON.parse(await readFile(fileURLToPath(new URL("../fixtures/art-coordinates-v1.json",import.meta.url))))
const reseal=m=>{const {manifest_sha256,...base}=m;return seal(base)}
test("exact incumbent run replays all three source-owned synthetic cases",async()=>{
  assert.deepEqual(await makeFixture(owner),known)
  const proof=await verifyReplay(owner,known)
  assert.deepEqual([proof.case_count,proof.path_count,proof.point_count],[3,44,206])
  assert.equal(proof.manifest_sha256,"2cc2a25824de5f865736bd07e8d70891c854fd7d6571fc3866640e1348df7136")
})
test("rejects mutation, noninteger data and unsupported domains",()=>{
  const mutated=structuredClone(known)
  mutated.cases[0].fold_paths[0][0][0]++
  assert.throws(()=>validateManifest(mutated),/digest mismatch/)
  mutated.cases[0].fold_paths[0][0][0]=0.1
  assert.throws(()=>validateManifest(reseal(mutated)),/Invalid drawn/)
  mutated.cases[0].fold_paths[0][0][0]=4097
  assert.throws(()=>validateManifest(reseal(mutated)),/Invalid drawn/)
  assert.throws(()=>validateManifest(reseal({...known,source_url:"https://example.invalid/x"})),/extended fixture/)
})
test("does not accept re-sealed fake provenance or uncertainty",()=>{
  const altered=structuredClone(known)
  altered.origin.class="unspecified"
  const changed=reseal(altered)
  assert.throws(()=>validateManifest(changed),/Origin/)
  const uncertainty={...known.uncertainty,max_absolute_per_axis_ticks:0}
  assert.throws(()=>validateManifest(reseal({...known,uncertainty})),/rounding evidence/)
})
test("a locally re-sealed fake coordinate fails deterministic replay",async()=>{
  const m=structuredClone(known)
  const c=m.cases[0]
  c.fold_paths[0][0][0]++
  c.fold_paths_sha256=createHash("sha256").update(JSON.stringify(c.fold_paths)).digest("hex")
  const reSealed=reseal(m)
  assert.equal(validateManifest(reSealed),true)
  await assert.rejects(verifyReplay(owner,reSealed),/Replay disagrees/)
})
test("changed dependency bytes fail source pin before import",async()=>{
  const tmp=await mkdtemp(resolve(tmpdir(),"lumen-art-negative-"))
  try {
    await cp(resolve(owner,"src/lib/kaleid.ts"),resolve(tmp,"src/lib/kaleid.ts"),{recursive:true})
    await cp(resolve(owner,"src/lib/core/geometry.ts"),resolve(tmp,"src/lib/core/geometry.ts"),{recursive:true})
    await appendFile(resolve(tmp,"src/lib/kaleid.ts"),"\n// drift\n")
    await assert.rejects(makeFixture(tmp),/Exact drawing source changed/)
  } finally {await rm(tmp,{recursive:true,force:true})}
})
