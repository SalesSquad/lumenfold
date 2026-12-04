import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs, validationVerdict } from "./qualify-openusd.mjs";

test("strict is the default and export-only must be explicit", () => {
  assert.equal(parseArgs([]), "strict");
  assert.equal(parseArgs(["--export-only"]), "export-only");
  for (const args of [["--fake"], ["--export-only", "extra"]]) assert.throws(() => parseArgs(args));
});

test("validator verdict requires a success marker and zero exit", () => {
  assert.equal(validationVerdict({ status: 0, stdout: "Success!\n" }), "passed");
  assert.equal(validationVerdict({ status: 0, stdout: "Failure" }), "unconfirmed");
  assert.equal(validationVerdict({ status: 1, stdout: "Success!" }), "failed");
  assert.equal(validationVerdict({ status: null, signal: "SIGTERM", stdout: "Success!" }), "failed");
  assert.equal(validationVerdict({ error: { code: "ENOENT" } }), "unavailable");
  assert.equal(validationVerdict({ error: { code: "ETIMEDOUT" }, status: 0 }), "failed");
});
