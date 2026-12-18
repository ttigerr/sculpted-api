import { EmailSignInRequest } from "@/contract";
import { readJson } from "@/lib/errors";
import { signInWithEmail } from "@/lib/auth/email-password";
import { withErrors } from "@/lib/with-auth";

// POST /api/auth/email/signin { email, password } -> TokenPair
export const POST = withErrors(async (req) => {
  const input = EmailSignInRequest.parse(await readJson(req));
  return Response.json(await signInWithEmail(input), {
    headers: { "Cache-Control": "no-store" },
  });
});
