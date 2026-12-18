import { EmailSignUpRequest } from "@/contract";
import { readJson } from "@/lib/errors";
import { signUpWithEmail } from "@/lib/auth/email-password";
import { withErrors } from "@/lib/with-auth";

// POST /api/auth/email/signup { email, password, name? } -> 201 TokenPair
export const POST = withErrors(async (req) => {
  const input = EmailSignUpRequest.parse(await readJson(req));
  return Response.json(await signUpWithEmail(input), {
    status: 201,
    headers: { "Cache-Control": "no-store" },
  });
});
