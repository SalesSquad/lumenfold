import { createServerFn } from "@tanstack/react-start";
import {
  generateGenMol,
  genMolAvailability,
  genMolRuntimeFromEnv,
  validateGenMolRequest,
  type GenMolRequest,
} from "./genmol.ts";

/** Configuration only; exposes neither credentials nor the endpoint override. */
export const getGenMolAvailability = createServerFn({ method: "POST" }).handler(async () =>
  genMolAvailability(genMolRuntimeFromEnv(process.env)),
);
export const generateWithGenMol = createServerFn({ method: "POST" })
  .validator((input: unknown): GenMolRequest => {
    const request = validateGenMolRequest(input);
    if (!request) throw new Error("Check the SAFE input and generation settings.");
    return request;
  })
  .handler(async ({ data }) => generateGenMol(data, genMolRuntimeFromEnv(process.env)));
