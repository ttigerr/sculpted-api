import {
  COMPASS_UPSERT_KEYS,
  CompassEnsure,
  CompassListQuery,
  CompassUpsert,
} from "@/contract";
import {
  ensureCompassEntry,
  listCompassEntries,
  upsertCompassEntry,
} from "@/lib/compass";
import { readJson } from "@/lib/errors";
import { withAuth } from "@/lib/with-auth";

// GET /api/compass?fromDate=YYYY-MM-DD[&toDate=YYYY-MM-DD] (inclusive),
// ordered by date ascending.
export const GET = withAuth(async (req, user) => {
  const params = new URL(req.url).searchParams;
  const query = CompassListQuery.parse({
    fromDate: params.get("fromDate") ?? undefined,
    toDate: params.get("toDate") ?? undefined,
  });
  return Response.json(await listCompassEntries(user.id, query));
});

// POST /api/compass
// - Full entry (any virtue/score/note field present): upsert by creationDate.
// - Otherwise `{ creationDate? }` or an empty body: get-or-create the day's
//   entry (default today in the user's timezone) from the saved virtues.
export const POST = withAuth(async (req, user) => {
  const body = await readJson(req);
  const isUpsert =
    typeof body === "object" &&
    body !== null &&
    COMPASS_UPSERT_KEYS.some((key) => key in body);

  if (isUpsert) {
    return Response.json(
      await upsertCompassEntry(user.id, CompassUpsert.parse(body)),
    );
  }

  const { creationDate } = CompassEnsure.parse(body);
  const { entry, created } = await ensureCompassEntry(user.id, creationDate);
  return Response.json(entry, { status: created ? 201 : 200 });
});
