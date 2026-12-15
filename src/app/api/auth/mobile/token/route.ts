import { MobileTokenRequest } from "@/contract";
import { readJson } from "@/lib/errors";
import { exchangeCode } from "@/lib/auth/mobile-bridge";
import { withErrors } from "@/lib/with-auth";

// POST /api/auth/mobile/token { code, codeVerifier } -> TokenPair
export const POST = withErrors(async (req) => {
  const { code, codeVerifier } = MobileTokenRequest.parse(await readJson(req));
  return Response.json(await exchangeCode(code, codeVerifier), {
    headers: { "Cache-Control": "no-store" },
  });
});
