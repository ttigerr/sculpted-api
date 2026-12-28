import { IntegrationsPut } from "@/contract";
import { readJson } from "@/lib/errors";
import { getIntegrations, putIntegrations } from "@/lib/integrations";
import { withAuth } from "@/lib/with-auth";

// Which device vendors (Garmin, COROS) the user is interested in connecting.
export const GET = withAuth(async (_req, user) => {
  return Response.json(await getIntegrations(user.id));
});

export const PUT = withAuth(async (req, user) => {
  const { interested } = IntegrationsPut.parse(await readJson(req));
  return Response.json(await putIntegrations(user.id, interested));
});
