import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  DEFAULT_GENMOL_BASE_URL,
  LOCAL_GENMOL_URL,
  generateGenMol,
  genMolAvailability,
  genMolRuntimeFromEnv,
  parseGenMolResponse,
  validateGenMolRequest,
  type GenMolRequest,
} from "./genmol.ts";
const valid: GenMolRequest = {
  smiles: "[*{20-30}]",
  num_molecules: 2,
  temperature: "1",
  noise: "0.5",
  step_size: 1,
  scoring: "QED",
  unique: true,
};
const success = { status: "success", molecules: [{ smiles: "CCO", score: 0.7 }] };

test("exact request shape and every numeric/type/notation boundary", () => {
  assert.deepEqual(validateGenMolRequest(valid), valid);
  for (const [field, values] of Object.entries({
    smiles: ["", "C C", "C\n", "x".repeat(32769), 1],
    num_molecules: [0, 1001, 1.5, "1", NaN],
    temperature: [0.5, "0.009", "10.01", "NaN", "Infinity", "1e0", ""],
    noise: [1, "-0.1", "2.01"],
    step_size: [0, 11, 1.5, "1"],
    scoring: ["qed", "other"],
    unique: [1, "true", null],
  }))
    for (const value of values)
      assert.equal(validateGenMolRequest({ ...valid, [field]: value }), null, `${field}: ${value}`);
  for (const value of [null, [], {}, { ...valid, extra: true }])
    assert.equal(validateGenMolRequest(value), null);
  for (const field of Object.keys(valid)) {
    const copy = { ...valid } as Record<string, unknown>;
    delete copy[field];
    assert.equal(validateGenMolRequest(copy), null);
  }
  for (const patch of [
    { num_molecules: 1000, temperature: "0.01", noise: "0", step_size: 10, scoring: "LogP" },
    { num_molecules: 1, temperature: "10", noise: "2", unique: false },
  ])
    assert.ok(validateGenMolRequest({ ...valid, ...patch }));
});
test("hosted exact URL/body and NGC credential precedence/fallback", async () => {
  assert.equal(
    genMolRuntimeFromEnv({ NGC_API_KEY: "ngc", NVIDIA_API_KEY: "fallback" }).apiKey,
    "ngc",
  );
  assert.equal(genMolRuntimeFromEnv({ NVIDIA_API_KEY: "fallback" }).apiKey, "fallback");
  const result = await generateGenMol(valid, {
    apiKey: "test-secret",
    fetchImpl: async (url, init) => {
      assert.equal(String(url), DEFAULT_GENMOL_BASE_URL);
      assert.equal(init?.method, "POST");
      assert.equal(init?.redirect, "error");
      assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer test-secret");
      assert.deepEqual(JSON.parse(String(init?.body)), valid);
      return Response.json(success);
    },
  });
  assert.deepEqual(result, { ok: true, molecules: success.molecules });
});
test("local inference sends no auth, configuration does not claim readiness", async () => {
  assert.deepEqual(genMolAvailability({ baseUrl: LOCAL_GENMOL_URL }), {
    configured: true,
    mode: "local",
    readiness: "not-checked",
  });
  assert.equal(genMolAvailability({}).configured, false);
  assert.equal(genMolAvailability({ apiKey: "key" }).mode, "hosted");
  assert.equal(
    (
      await generateGenMol(valid, {
        baseUrl: LOCAL_GENMOL_URL,
        apiKey: "never-send",
        fetchImpl: async (url, init) => {
          assert.equal(String(url), LOCAL_GENMOL_URL);
          assert.equal(init?.redirect, "error");
          assert.equal("Authorization" in (init?.headers as object), false);
          return Response.json(success);
        },
      })
    ).ok,
    true,
  );
});
test("response requires success, ordinary SMILES objects, finite scores and bounded count", () => {
  assert.deepEqual(parseGenMolResponse(success), success.molecules);
  for (const value of [
    null,
    [],
    {},
    { molecules: success.molecules },
    { status: "failed", error: "failure" },
    { status: "success", molecules: [] },
    ...[
      "CC",
      { smiles: "CC" },
      { smiles: "C C", score: 1 },
      { smiles: "CC", score: Infinity },
      { smiles: "CC", score: "1" },
      { smiles: "", score: 1 },
    ].map((m) => ({ status: "success", molecules: [m] })),
    { status: "success", molecules: Array(1001).fill(success.molecules[0]) },
  ])
    assert.equal(parseGenMolResponse(value), null);
  assert.equal(
    parseGenMolResponse({ status: "success", molecules: Array(1000).fill(success.molecules[0]) })
      ?.length,
    1000,
  );
});
test("invalid input, missing key and invalid endpoint never fetch", async () => {
  const fetchImpl: typeof fetch = async () => {
    assert.fail("unexpected fetch");
  };
  assert.equal((await generateGenMol({}, { apiKey: "key", fetchImpl })).ok, false);
  assert.equal((await generateGenMol(valid, { fetchImpl })).ok, false);
  for (const baseUrl of [
    "ftp://localhost/generate",
    "http://example.com/generate",
    "https://user:pass@example.com/",
    "invalid",
    "https://example.com/?secret=1",
    "https://example.com/generate",
    "http://localhost/",
    "http://localhost/health",
    "http://127.0.0.1/generate/",
    "http://[::1]/v1/generate",
  ])
    assert.equal((await generateGenMol(valid, { apiKey: "key", baseUrl, fetchImpl })).ok, false);
});
test("HTTP, failed, malformed, oversized, excessive result count and network failures are safe", async () => {
  for (const response of [
    new Response("private", { status: 503 }),
    Response.json({ status: "failed", error: "private" }),
    new Response("not-json private"),
    Response.json({ status: "success", molecules: Array(3).fill(success.molecules[0]) }),
    new Response("x".repeat(2_000_001)),
    Response.json({ status: "unknown" }),
  ]) {
    const result = await generateGenMol(valid, {
      apiKey: "private-key",
      fetchImpl: async () => response,
    });
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
  const result = await generateGenMol(valid, {
    apiKey: "private",
    fetchImpl: async () => {
      throw Error("private");
    },
  });
  assert.equal(result.ok, false);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});
test("abort timeout is distinguished and does not expose upstream details", async () => {
  const result = await generateGenMol(valid, {
    apiKey: "key",
    timeoutMs: 1,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener("abort", () => reject(Error("private"))),
      ),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /timed out/);
});

test("real loopback redirects never reach an unadmitted endpoint", async () => {
  let requests = 0;
  let escaped = 0;
  const server = createServer((req, res) => {
    req.resume();
    if (req.url === "/generate") {
      requests++;
      res.writeHead(307, { Location: "/unadmitted" });
      res.end();
    } else {
      escaped++;
      res.end(JSON.stringify(success));
    }
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const result = await generateGenMol(valid, { baseUrl: `http://127.0.0.1:${addr.port}/generate`, timeoutMs: 2000 });
    assert.equal(result.ok, false);
    assert.equal(requests, 1);
    assert.equal(escaped, 0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("non-success body is cancelled and invalid UTF-8 is rejected", async () => {
  let cancelled = false;
  const bad = new Response(new ReadableStream({ cancel() { cancelled = true; return new Promise<void>(() => {}); } }), { status: 503 });
  assert.equal((await generateGenMol(valid, { apiKey: "fake", fetchImpl: async () => bad })).ok, false);
  assert.equal(cancelled, true);
  // A replacement character could otherwise silently normalize corrupted upstream data.
  const malformed = new Uint8Array([...new TextEncoder().encode('{"status":"success","molecules":[{"smiles":"CCO","score":0.7,"ignored":"'),255,...new TextEncoder().encode('"}]}')]);
  assert.equal((await generateGenMol(valid, { apiKey: "fake", fetchImpl: async () => new Response(malformed) })).ok, false);
});

test("oversized streaming response aborts and cancels without waiting for cancellation", async () => {
  let signal: AbortSignal | null | undefined;
  let cancelled = false;
  const result = await generateGenMol(valid, {
    apiKey: "fake",
    fetchImpl: async (_url, init) => {
      signal = init?.signal;
      return new Response(new ReadableStream({
        start(c) { c.enqueue(new Uint8Array(2_000_001)); },
        cancel() { cancelled = true; return new Promise<void>(() => {}); },
      }));
    },
  });
  assert.equal(result.ok, false);
  assert.equal(signal?.aborted, true);
  assert.equal(cancelled, true);
  if (!result.ok) assert.match(result.error, /oversized/);
});
