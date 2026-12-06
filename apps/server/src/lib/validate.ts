import type { ApiErrorBody } from "@aiodeploy/shared";
import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";

export function validateJson<T extends ZodType>(schema: T) {
  return validate("json", schema);
}

export function validateQuery<T extends ZodType>(schema: T) {
  return validate("query", schema);
}

function validate<T extends ZodType, Target extends "json" | "query">(target: Target, schema: T) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const body: ApiErrorBody = {
        error: {
          code: "validation_failed",
          message: "Request validation failed",
          issues: result.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      };
      return c.json(body, 400);
    }
  });
}
