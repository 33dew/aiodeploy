import { ApiError } from "./api";

export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    result[issue.path] ??= issue.message;
  }
  return result;
}

export function errorMessage(error: unknown): string | undefined {
  if (!error) {
    return undefined;
  }
  if (error instanceof ApiError) {
    return error.code === "validation_failed" ? undefined : error.message;
  }
  return "Something went wrong. Check your connection and try again.";
}
