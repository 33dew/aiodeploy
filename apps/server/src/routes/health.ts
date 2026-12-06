import type { HealthResponse } from "@aiodeploy/shared";
import { Hono } from "hono";
import type { AppEnv } from "../context.ts";
import { VERSION } from "../version.ts";

export function healthRoutes() {
  return new Hono<AppEnv>().get("/", (c) => c.json<HealthResponse>({ ok: true, version: VERSION }));
}
