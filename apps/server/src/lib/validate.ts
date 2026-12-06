import type { ApiErrorBody } from "@aiodeploy/shared";
import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";

export function validateJson<T extends ZodType>(schema: T) {
  return zValidator("json", schema, (result, c) => {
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
