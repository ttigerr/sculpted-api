import { ZodError } from "zod";
import type { ErrorBody } from "@/contract";
import { HttpError } from "./http-error";

/** The Postgres SQLSTATE of `err` or any error in its `cause` chain. */
export function pgErrorCode(err: unknown): string | undefined {
  let current: unknown = err;
  for (let depth = 0; current && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export function errorJson(status: number, body: ErrorBody): Response {
  return Response.json(body, { status });
}

export function toErrorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return errorJson(err.status, {
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
  }
  if (err instanceof ZodError) {
    const issues = err.issues.map((issue) => ({
      path: issue.path.map(String).join(".") || "body",
      message: issue.message,
    }));
    const first = issues[0];
    return errorJson(400, {
      message: first ? `${first.path}: ${first.message}` : "Invalid request",
      code: "validation_failed",
      issues,
    });
  }
  // 23503: a write referenced a neon_auth user that no longer exists (the
  // account was deleted while its short-lived JWT is still valid).
  if (pgErrorCode(err) === "23503") {
    return errorJson(401, {
      message: "Account no longer exists",
      code: "account_deleted",
    });
  }
  console.error("Unhandled API error:", err);
  return errorJson(500, { message: "Internal server error" });
}

/** Parses a JSON request body; an empty body reads as `{}`. */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON", "invalid_json");
  }
}
