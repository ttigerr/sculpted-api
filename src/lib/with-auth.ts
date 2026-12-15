import { unstable_rethrow } from "next/navigation";
import { requireUser, type AuthenticatedUser } from "./auth/access-token";
import { toErrorResponse } from "./errors";

type Handler<Ctx> = (
  req: Request,
  user: AuthenticatedUser,
  ctx: Ctx,
) => Promise<Response> | Response;

/**
 * Auth middleware for protected route handlers: verifies the Neon Auth JWT,
 * passes the caller to `handler`, and maps thrown errors to the error envelope.
 */
export function withAuth<Ctx = unknown>(handler: Handler<Ctx>) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const user = await requireUser(req);
      return await handler(req, user, ctx);
    } catch (err) {
      // Let Next.js handle its own control-flow errors (e.g. prerender bail-out).
      unstable_rethrow(err);
      return toErrorResponse(err);
    }
  };
}

/** Error mapping for public routes. */
export function withErrors<Ctx = unknown>(
  handler: (req: Request, ctx: Ctx) => Promise<Response> | Response,
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      unstable_rethrow(err);
      return toErrorResponse(err);
    }
  };
}
