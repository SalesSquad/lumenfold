/** Only authored 2D art fixtures. No remote imports, model objects or general data ingestion. */
import {createHash} from "node:crypto"
import {constants} from "node:fs"
import {mkdir,mkdtemp,open,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {resolve,dirname} from "node:path"
import {fileURLToPath,pathToFileURL} from "node:url"

const SHA=/^[a-f0-9]{64}$/
export const SCHEMA="lumenfold.art-coordinate-fixture/v1"
export const BASELINE="8dd057fe3ad49a7b6e505d358bad7177439b020c"
const FIXTURE_ID="authored-kaleidoscope-grid"
const TICKS=4096
const TOP_KEYS=["schema","id","origin","uncertainty","cases","manifest_sha256"]
const PINS=Object.freeze({
  "src/lib/core/geometry.ts":"b167c83cb3ca88331d9943cc6b00185eec794141",
  "src/lib/kaleid.ts":"2c98a037feb579f3aab5d03d57ca210c2f7cc4d1",
})
// Embedded deterministic art inputs. There is deliberately no external point
// ingestion, semantic target name, external file catalog or model handle.
const RECIPES=Object.freeze([
  ["diamond-3",3,[[0,1024],[680,0],[0,-768],[-1024,0],[0,1024]]],
  ["angle-7",7,[[256,512],[512,256],[1024,-256],[1536,256]]],
  ["arc-12",12,[[900,0],[812,384],[600,670],[294,876],[0,900]]],
])
const ORIGIN={
  class:"synthetic-art-geometry",
  repository:"SalesSquad/lumenfold",
  upstream_commit:BASELINE,
  source_blobs:PINS,
  route:"incumbent-foldPoints-js",
  coordinate_system:"art-plane-nondimensional",
}
const UNCERTAINTY={
  type:"rounding-bound-only",
  grid_ticks_per_unit:TICKS,
  max_absolute_per_axis_ticks:0.5,
  interpretation:"Deterministic choice of nearest coordinate tick; not a confidence interval or a measurement claim.",
}

function need(value,message){
  if (!value) throw new TypeError(message)
}
function keys(obj,expected){
  return obj!=null && typeof obj==="object" && !Array.isArray(obj) &&
    Object.keys(obj).length===expected.length && expected.every(k=>Object.hasOwn(obj,k))
}
function stable(value) {
  if(Array.isArray(value))return value.map(stable)
  if(value!==null&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]))
  return value
}
const json=value=>JSON.stringify(stable(value))
const digest=value=>createHash("sha256").update(json(value)).digest("hex")
const gitBlob=bytes=>createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")
export function seal(payload) {
  return {...payload,manifest_sha256:digest(payload)}
}
function same(a,b){return json(a)===json(b)}
function point(p){
  return Array.isArray(p)&&p.length===2&&p.every(q=>Number.isSafeInteger(q)&&Math.abs(q)<=TICKS)
}
export function validateManifest(m){
  need(keys(m,TOP_KEYS)&&m.schema===SCHEMA&&m.id===FIXTURE_ID,"Unsupported or extended fixture manifest")
  need(same(m.origin,ORIGIN),"Origin does not match the pinned synthetic fixture")
  need(same(m.uncertainty,UNCERTAINTY),"Unsupported or unstated rounding evidence")
  need(Array.isArray(m.cases)&&m.cases.length===RECIPES.length,"Unexpected cases")
  m.cases.forEach((c,i)=>{
    const [id,symmetry,stroke]=RECIPES[i]
    need(keys(c,["id","symmetry","source_stroke","fold_paths","fold_paths_sha256"])&&c.id===id
      && c.symmetry===symmetry&&same(c.source_stroke,stroke),"Unexpected authored case or source stroke")
    need(Array.isArray(c.fold_paths)&&c.fold_paths.length===2*symmetry
      && c.fold_paths.every(p=>Array.isArray(p)&&p.length===stroke.length&&p.every(point)),
      "Invalid drawn canvas coordinates or path counts")
    need(SHA.test(c.fold_paths_sha256)&&c.fold_paths_sha256===digest(c.fold_paths),"Fold path digest mismatch")
  })
  const {manifest_sha256,...base}=m
  need(typeof manifest_sha256==="string"&&SHA.test(manifest_sha256)&&manifest_sha256===digest(base),"Manifest digest mismatch")
  return true
}

async function pinnedGeometry(ownerRoot) {
  // Stage only the exact bytes that passed validation, without importing any
  // adjacent modules from the checkout. The authored fold uses no lazy loads.
  const snapshot=await mkdtemp(resolve(tmpdir(),"lumen-art-fixture-"))
  try {
    for(const [rel,d] of Object.entries(PINS)){
      const bytes=await boundedRead(resolve(ownerRoot,rel), 32768)
      need(gitBlob(bytes)===d,`Exact drawing source changed: ${rel}`)
      const path=resolve(snapshot,rel)
      await mkdir(dirname(path),{recursive:true})
      await writeFile(path,bytes,{flag:"wx"})
    }
    await writeFile(resolve(snapshot,"package.json"),'{"type":"module"}\n',{flag:"wx"})
    return await import(pathToFileURL(resolve(snapshot,"src/lib/core/geometry.ts")).href)
  } finally {await rm(snapshot,{recursive:true,force:true})}
}

async function boundedRead(file,limit){
  const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const stat=await fd.stat()
    need(stat.isFile()&&stat.size<=limit,"Unsupported artifact size or type")
    const buf=Buffer.alloc(limit+1)
    let size=0
    while(size<buf.length){
      const {bytesRead}=await fd.read(buf,size,buf.length-size,size)
      if(!bytesRead)break
      size+=bytesRead
    }
    need(size<=limit,"Unsupported artifact size")
    return buf.subarray(0,size)
  }finally{await fd.close()}
}

export async function makeFixture(ownerRoot) {
  const {foldPoints,quantizeStroke}=await pinnedGeometry(ownerRoot)
  const cases=RECIPES.map(([id,symmetry,source_stroke])=>{
    const seed=source_stroke.map(([x,y])=>({x:x/TICKS,y:y/TICKS}))
    const fold_paths=foldPoints(seed,symmetry).map(raw=>{
      const rounded=quantizeStroke(raw,1/TICKS)
      return rounded.map(({x,y},i)=>{
        const exact=raw[i]
        need(Math.max(Math.abs(exact.x-x),Math.abs(exact.y-y))*TICKS<=0.5+1e-10,"Rounding bound failure")
        return [x*TICKS || 0,y*TICKS || 0]
      })
    })
    return {id,symmetry,source_stroke,fold_paths,fold_paths_sha256:digest(fold_paths)}
  })
  const result=seal({schema:SCHEMA,id:FIXTURE_ID,origin:ORIGIN,uncertainty:UNCERTAINTY,cases})
  validateManifest(result)
  return result
}

export async function verifyReplay(ownerRoot,m) {
  validateManifest(m)
  const regenerated=await makeFixture(ownerRoot)
  need(same(regenerated,m),"Replay disagrees despite a valid serialization seal")
  return {schema:"lumenfold.art-coordinate-replay/v1",upstream_commit:BASELINE,
    manifest_sha256:m.manifest_sha256,case_count:m.cases.length,
    path_count:m.cases.reduce((v,c)=>v+c.fold_paths.length,0),
    point_count:m.cases.reduce((v,c)=>v+c.fold_paths.reduce((n,p)=>n+p.length,0),0),
    exact_replay:true,mode:"local-synthetic-art",
    rounding_bound:"0.5 grid ticks per axis; no empirical measurement"}
}

async function main(){
  const [op,project,file]=process.argv.slice(2)
  if(!project || !file || !["--write","--verify"].includes(op)){
    throw Error("Usage: node scripts/synthetic-coordinate-fixture.mjs (--write|--verify) EXACT_OWNER_ROOT MANIFEST")
  }
  const ownerRoot=resolve(project)
  if(op==="--write"){
    const out=await makeFixture(ownerRoot)
    await writeFile(file,JSON.stringify(out,null,2)+"\n",{flag:"wx"})
    console.log(JSON.stringify(await verifyReplay(ownerRoot,out)))
  }else{
    const data=await boundedRead(file,32768)
    console.log(JSON.stringify(await verifyReplay(ownerRoot,JSON.parse(data)),null,2))
  }
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(e=>{console.error(e.message);process.exitCode=1})
}
