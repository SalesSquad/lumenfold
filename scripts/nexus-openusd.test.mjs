import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { verifyEvidence, gitBlobHash } from "./nexus-openusd.mjs";

test("Git blob pin hashes bytes including Git object header", () => {
  assert.equal(gitBlobHash(Buffer.from("hello\n")), "ce013625030ba8dba906f756967f9e9ca394464a");
});
test("evidence verifier requires exact member set, strict receipt, source and replay", () => {
  const root = mkdtempSync(join(tmpdir(),"nexus-test-"));
  const source = "a".repeat(40);
  try {
    const results = ["caffeine","aspirin","backbone","identifier-collision"].map(fixture => {
      const bytes = Buffer.from(fixture);
      writeFileSync(join(root,fixture+".usda"),bytes);
      return { fixture, bytes:bytes.length, sha256:createHash("sha256").update(bytes).digest("hex"),
        structuralDigest:"test", positionMethod:"test", validation:"passed" };
    });
    writeFileSync(join(root,"qualification.json"),"{}");
    const receipt = {schema:"lumenfold.openusd-qualification/v1", sourceRevision:source, mode:"strict",
      fixtureClass:"built-in-public-and-synthetic", outcome:"passed", validator:"usdchecker --strict",results};
    const reference = {sourceRevision:source,results:structuredClone(results)};
    assert.equal(verifyEvidence(root,receipt,reference,source).replayVerified,true);
    for (const patch of [{sourceRevision:"b".repeat(40)},{outcome:"export-only"},{mode:"export-only"},
      {results:[results[0],results[0],results[2],results[3]]}])
      assert.throws(()=>verifyEvidence(root,{...receipt,...patch},reference,source));
    assert.throws(()=>verifyEvidence(root,receipt,{...reference,results:reference.results.map(r=>({...r,sha256:"0".repeat(64)}))},source));
    writeFileSync(join(root,"extra"),"x");
    assert.throws(()=>verifyEvidence(root,receipt,reference,source));
    rmSync(join(root,"extra"));
    writeFileSync(join(root,"caffeine.usda"),"tampered");
    assert.throws(()=>verifyEvidence(root,receipt,reference,source));
  } finally { rmSync(root,{recursive:true,force:true}); }
});
