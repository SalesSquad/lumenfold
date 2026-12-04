import {test} from "node:test";
import assert from "node:assert/strict";
import {consumerReceipt} from "./qualify-blender-openusd.mjs";
test("consumer receipt requires exact artifact, source counts and geometry evidence",()=>{
  const expected={sha256:"a".repeat(64),atoms:14,bonds:15};
  const row={schema:"lumenfold.blender-consumer/v1",...expected,blender:"5.2",openusd:"0.26.3",prototypes:3,
    localGeometryVerified:true,unitConversionApplied:false,rendered:false,scientificProof:false};
  const result=r=>({status:0,stdout:"LUMENFOLD_CONSUMER="+JSON.stringify(r)});
  assert.deepEqual(consumerReceipt(result(row),expected),row);
  for(const patch of [{sha256:"b".repeat(64)},{atoms:13},{bonds:14},{prototypes:0},{localGeometryVerified:false},{rendered:true},{scientificProof:true}])
    assert.throws(()=>consumerReceipt(result({...row,...patch}),expected));
  assert.throws(()=>consumerReceipt({status:0,stdout:"Blender quit"},expected));
  assert.throws(()=>consumerReceipt({...result(row),status:1},expected));
  assert.throws(()=>consumerReceipt({...result(row),stdout:result(row).stdout+"\n"+result(row).stdout},expected));
});
