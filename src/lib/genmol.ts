/** Hosted NVIDIA GenMol SAFE-input contract. Endpoint and credentials are server-only. */
export const DEFAULT_GENMOL_BASE_URL =
  "https://health.api.nvidia.com/v1/biology/nvidia/genmol/generate";
export const LOCAL_GENMOL_URL = "http://localhost:8000/generate";
export const GENMOL_TIMEOUT_MS = 30_000;
export const GENMOL_MAX_INPUT = 32768;
export type GenMolRequest = {
  /** SAFE notation, despite the upstream field name. No SMILES-to-SAFE conversion. */
  smiles: string;
  num_molecules: number;
  temperature: string;
  noise: string;
  step_size: number;
  scoring: "QED" | "LogP";
  unique: boolean;
};
export type GenMolMolecule = { smiles: string; score: number };
export type GenMolResult = { ok: true; molecules: GenMolMolecule[] } | { ok: false; error: string };
export type GenMolRuntime = {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};
export type GenMolAvailability = {
  configured: boolean;
  mode: "hosted" | "local" | "unavailable";
  readiness: "not-checked";
};
const PATTERN = /^[A-Za-z0-9@+\-#=().\[\]{}%/*\\:]+$/u;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const decimal = (v: unknown, min: number, max: number): v is string =>
  typeof v === "string" &&
  /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(v) &&
  v.length <= 16 &&
  Number(v) >= min &&
  Number(v) <= max;
export function validateGenMolRequest(value: unknown): GenMolRequest | null {
  if (!object(value)) return null;
  const keys = [
    "smiles",
    "num_molecules",
    "temperature",
    "noise",
    "step_size",
    "scoring",
    "unique",
  ];
  if (
    Object.keys(value).length !== keys.length ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    return null;
  const v = value;
  if (
    typeof v.smiles !== "string" ||
    !v.smiles.length ||
    v.smiles.length > GENMOL_MAX_INPUT ||
    !PATTERN.test(v.smiles)
  )
    return null;
  if (
    !Number.isInteger(v.num_molecules) ||
    (v.num_molecules as number) < 1 ||
    (v.num_molecules as number) > 1000
  )
    return null;
  if (!decimal(v.temperature, 0.01, 10) || !decimal(v.noise, 0, 2)) return null;
  if (!Number.isInteger(v.step_size) || (v.step_size as number) < 1 || (v.step_size as number) > 10)
    return null;
  if ((v.scoring !== "QED" && v.scoring !== "LogP") || typeof v.unique !== "boolean") return null;
  return {
    smiles: v.smiles,
    num_molecules: v.num_molecules as number,
    temperature: v.temperature,
    noise: v.noise,
    step_size: v.step_size as number,
    scoring: v.scoring,
    unique: v.unique,
  };
}
export function parseGenMolResponse(value: unknown): GenMolMolecule[] | null {
  if (
    !object(value) ||
    value.status !== "success" ||
    !Array.isArray(value.molecules) ||
    !value.molecules.length ||
    value.molecules.length > 1000
  )
    return null;
  const out: GenMolMolecule[] = [];
  for (const item of value.molecules) {
    if (
      !object(item) ||
      typeof item.smiles !== "string" ||
      !item.smiles.length ||
      item.smiles.length > GENMOL_MAX_INPUT ||
      !PATTERN.test(item.smiles) ||
      typeof item.score !== "number" ||
      !Number.isFinite(item.score)
    )
      return null;
    out.push({ smiles: item.smiles, score: item.score });
  }
  return out;
}
function endpointFor(runtime: GenMolRuntime): { endpoint: URL; local: boolean } | null {
  try {
    const endpoint = new URL(runtime.baseUrl || DEFAULT_GENMOL_BASE_URL);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
    if (endpoint.username || endpoint.password || endpoint.hash || endpoint.search) return null;
    if (local) {
      if (
        (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") ||
        endpoint.pathname !== "/generate"
      )
        return null;
      return { endpoint, local: true };
    }
    // Never forward an NVIDIA credential to an arbitrary HTTPS override. Hosted
    // generation is pinned to NVIDIA's documented endpoint; overrides are loopback-only.
    if (endpoint.href !== DEFAULT_GENMOL_BASE_URL) return null;
    return { endpoint, local: false };
  } catch {
    return null;
  }
}
/** Configuration only. No readiness probe and no inference/network call. */
export function genMolAvailability(runtime: GenMolRuntime): GenMolAvailability {
  const target = endpointFor(runtime);
  const configured = !!target && (target.local || !!runtime.apiKey);
  return {
    configured,
    mode: configured ? (target!.local ? "local" : "hosted") : "unavailable",
    readiness: "not-checked",
  };
}
/** Environment is passed only by the server handler, never read at client-module import. */
export function genMolRuntimeFromEnv(env: Record<string, string | undefined>): GenMolRuntime {
  return { apiKey: env.NGC_API_KEY || env.NVIDIA_API_KEY, baseUrl: env.NVIDIA_GENMOL_BASE_URL };
}
export async function generateGenMol(
  value: unknown,
  runtime: GenMolRuntime = {},
): Promise<GenMolResult> {
  const request = validateGenMolRequest(value);
  if (!request) return { ok: false, error: "Check the SAFE input and generation settings." };
  const target = endpointFor(runtime);
  if (!target || !genMolAvailability(runtime).configured)
    return { ok: false, error: "NVIDIA GenMol is not configured." };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), runtime.timeoutMs ?? GENMOL_TIMEOUT_MS);
  try {
    const response = await (runtime.fetchImpl ?? fetch)(target.endpoint, {
      method: "POST",
      // Endpoint admission is only meaningful if the HTTP client never follows redirects.
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(!target.local ? { Authorization: `Bearer ${runtime.apiKey}` } : {}),
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    if (!response.ok || response.redirected) {
      controller.abort();
      void response.body?.cancel().catch(() => undefined);
      return { ok: false, error: "NVIDIA GenMol could not complete that request." };
    }
    // Bound the upstream body before JSON parsing; cancel oversized streams.
    const reader = response.body?.getReader();
    if (!reader) throw Error();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.length;
      if (size > 2_000_000) {
        // Abort the upstream connection as well as cancelling its stream.
        controller.abort();
        void reader.cancel().catch(() => undefined);
        return { ok: false, error: "NVIDIA GenMol returned an oversized response." };
      }
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return { ok: false, error: "NVIDIA GenMol returned an unreadable response." };
    }
    if (object(body) && body.status === "failed" && typeof body.error === "string")
      return {
        ok: false,
        error: "NVIDIA GenMol reported a generation failure. Review the SAFE input.",
      };
    const molecules = parseGenMolResponse(body);
    return molecules && molecules.length <= request.num_molecules
      ? { ok: true, molecules }
      : { ok: false, error: "NVIDIA GenMol returned an unsupported response." };
  } catch {
    return {
      ok: false,
      error: controller.signal.aborted
        ? "NVIDIA GenMol timed out. Try a smaller request."
        : "NVIDIA GenMol is temporarily unavailable.",
    };
  } finally {
    clearTimeout(timeout);
  }
}
