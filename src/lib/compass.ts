import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { compassEntries } from "@/db/schema/compass-entries";
import { DEFAULT_TIMEZONE, userProfiles } from "@/db/schema/user-profiles";
import { userVirtues } from "@/db/schema/user-virtues";
import type { CompassEntry, CompassListQuery, CompassUpsert } from "@/contract";
import { HttpError } from "./http-error";
import { localDate } from "./dates";

type CompassRow = typeof compassEntries.$inferSelect;

/** The app's formula; the database computes the same value as a generated column. */
export function computeOverallScore(s1: number, s2: number, s3: number): number {
  return Math.floor(((s1 + s2 + s3) * 100) / 30);
}

export function toCompassDto(row: CompassRow): CompassEntry {
  return {
    id: row.id,
    creationDate: row.entryDate,
    virtue1: row.virtue1,
    virtue1Score: row.virtue1Score,
    virtue1Note: row.virtue1Note ?? undefined,
    virtue2: row.virtue2,
    virtue2Score: row.virtue2Score,
    virtue2Note: row.virtue2Note ?? undefined,
    virtue3: row.virtue3,
    virtue3Score: row.virtue3Score,
    virtue3Note: row.virtue3Note ?? undefined,
    overallScore: row.overallScore,
  };
}

export async function listCompassEntries(
  userId: string,
  query: CompassListQuery,
): Promise<CompassEntry[]> {
  const rows = await db
    .select()
    .from(compassEntries)
    .where(
      and(
        eq(compassEntries.userId, userId),
        gte(compassEntries.entryDate, query.fromDate),
        query.toDate ? lte(compassEntries.entryDate, query.toDate) : undefined,
      ),
    )
    .orderBy(asc(compassEntries.entryDate));
  return rows.map(toCompassDto);
}

/**
 * Whole-entry upsert keyed by (user, creationDate). Also saves the entry's
 * virtues as the user's virtues when none are saved yet, so the current app's
 * onboarding (which only posts today's entry) enables daily auto-creation.
 */
export async function upsertCompassEntry(
  userId: string,
  body: CompassUpsert,
): Promise<CompassEntry> {
  const fields = {
    virtue1: body.virtue1,
    virtue1Score: body.virtue1Score,
    virtue1Note: body.virtue1Note ?? null,
    virtue2: body.virtue2,
    virtue2Score: body.virtue2Score,
    virtue2Note: body.virtue2Note ?? null,
    virtue3: body.virtue3,
    virtue3Score: body.virtue3Score,
    virtue3Note: body.virtue3Note ?? null,
  };

  const [[row]] = await db.batch([
    db
      .insert(compassEntries)
      .values({ userId, entryDate: body.creationDate, ...fields })
      .onConflictDoUpdate({
        target: [compassEntries.userId, compassEntries.entryDate],
        // $onUpdate does not fire inside ON CONFLICT, so set updatedAt here.
        // overall_score is generated and must not be listed.
        set: { ...fields, updatedAt: new Date() },
      })
      .returning(),
    db
      .insert(userVirtues)
      .values(
        [body.virtue1, body.virtue2, body.virtue3].map((virtue, i) => ({
          userId,
          position: i + 1,
          virtue,
        })),
      )
      .onConflictDoNothing(),
  ]);
  return toCompassDto(row);
}

async function findEntry(userId: string, entryDate: string) {
  const [row] = await db
    .select()
    .from(compassEntries)
    .where(
      and(
        eq(compassEntries.userId, userId),
        eq(compassEntries.entryDate, entryDate),
      ),
    )
    .limit(1);
  return row;
}

async function userTimezone(userId: string): Promise<string> {
  const [profile] = await db
    .select({ timezone: userProfiles.timezone })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
  return profile?.timezone ?? DEFAULT_TIMEZONE;
}

/**
 * Daily get-or-create. Returns the entry for `creationDate` (default: today in
 * the user's profile timezone); if there is none, creates it from the user's
 * saved virtues with all scores at 0. Safe under concurrent calls: the unique
 * (user_id, entry_date) index decides the winner and everyone reads it back.
 */
export async function ensureCompassEntry(
  userId: string,
  creationDate?: string,
): Promise<{ entry: CompassEntry; created: boolean }> {
  const entryDate = creationDate ?? localDate(await userTimezone(userId));

  const existing = await findEntry(userId, entryDate);
  if (existing) return { entry: toCompassDto(existing), created: false };

  const virtues = await db
    .select({ position: userVirtues.position, virtue: userVirtues.virtue })
    .from(userVirtues)
    .where(eq(userVirtues.userId, userId))
    .orderBy(asc(userVirtues.position));
  const byPosition = new Map(virtues.map((v) => [v.position, v.virtue]));
  const [virtue1, virtue2, virtue3] = [1, 2, 3].map((p) => byPosition.get(p));
  if (!virtue1 || !virtue2 || !virtue3) {
    throw new HttpError(
      409,
      "No saved virtues yet: save three virtues (PUT /api/me/virtues) or post a full entry first",
      "virtues_not_set",
    );
  }

  const [inserted] = await db
    .insert(compassEntries)
    .values({ userId, entryDate, virtue1, virtue2, virtue3 })
    .onConflictDoNothing({
      target: [compassEntries.userId, compassEntries.entryDate],
    })
    .returning();
  if (inserted) return { entry: toCompassDto(inserted), created: true };

  // Lost a race with a concurrent create: read the winner.
  const winner = await findEntry(userId, entryDate);
  if (!winner) throw new Error("compass entry vanished after conflict");
  return { entry: toCompassDto(winner), created: false };
}
