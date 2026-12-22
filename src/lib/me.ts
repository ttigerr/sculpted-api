import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { authUser } from "@/db/external/neon-auth";
import { userProfiles } from "@/db/schema/user-profiles";
import { userVirtues } from "@/db/schema/user-virtues";
import type { Me, MePatch, UserVirtues } from "@/contract";
import { HttpError } from "./http-error";

type ProfileRow = typeof userProfiles.$inferSelect;

function toProfileDto(row: ProfileRow | null): Me["profile"] {
  if (!row) return null;
  return {
    displayName: row.displayName,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    gender: row.gender,
    birthday: row.birthday,
    timezone: row.timezone,
    reminderTime: row.reminderTime,
  };
}

export async function getMe(userId: string): Promise<Me> {
  const [row] = await db
    .select({ user: authUser, profile: userProfiles })
    .from(authUser)
    .leftJoin(userProfiles, eq(userProfiles.userId, authUser.id))
    .where(eq(authUser.id, userId))
    .limit(1);
  // A valid JWT whose auth user is gone: the account was deleted.
  if (!row) {
    throw new HttpError(401, "Account no longer exists", "account_deleted");
  }
  return {
    id: row.user.id,
    name: row.user.name ?? "",
    email: row.user.email,
    image: row.user.image,
    profile: toProfileDto(row.profile),
  };
}

export async function updateMe(userId: string, patch: MePatch): Promise<Me> {
  await db
    .insert(userProfiles)
    .values({ userId, ...patch })
    .onConflictDoUpdate({
      target: userProfiles.userId,
      set: { ...patch, updatedAt: new Date() },
    });
  return getMe(userId);
}

/**
 * Deletes the Neon Auth identity. Managed Auth exposes no self-service
 * delete, so this is a direct delete on neon_auth."user"; Neon's own FKs
 * cascade sessions and accounts, and ours cascade every app table.
 */
export async function deleteMe(userId: string): Promise<void> {
  await db.execute(sql`delete from neon_auth."user" where id = ${userId}`);
}

export async function getUserVirtues(userId: string): Promise<UserVirtues> {
  const rows = await db
    .select({ virtue: userVirtues.virtue })
    .from(userVirtues)
    .where(eq(userVirtues.userId, userId))
    .orderBy(asc(userVirtues.position));
  return { virtues: rows.map((r) => r.virtue) };
}

export async function putUserVirtues(
  userId: string,
  virtues: string[],
): Promise<UserVirtues> {
  await db.transaction(async (tx) => {
    await tx.delete(userVirtues).where(eq(userVirtues.userId, userId));
    await tx.insert(userVirtues).values(
      virtues.map((virtue, i) => ({ userId, position: i + 1, virtue })),
    );
  });
  return { virtues };
}

/** True until the user has saved virtues (i.e. finished onboarding). */
export async function needsOnboarding(userId: string): Promise<boolean> {
  const rows = await db
    .select({ position: userVirtues.position })
    .from(userVirtues)
    .where(eq(userVirtues.userId, userId))
    .limit(1);
  return rows.length === 0;
}
