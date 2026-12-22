import { z } from "zod";
import { IsoDate } from "./common";
import { VirtueName } from "./compass";

export const Gender = z.enum(["Male", "Female", "Other"]);

function isIanaTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const Timezone = z
  .string()
  .min(1)
  .refine(isIanaTimezone, "must be an IANA timezone, e.g. Asia/Vientiane");

export const ReminderTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "must be HH:MM or HH:MM:SS");

export const Profile = z.object({
  displayName: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  gender: Gender.nullable(),
  birthday: IsoDate.nullable(),
  timezone: z.string(),
  reminderTime: z.string().nullable(),
});
export type Profile = z.infer<typeof Profile>;

export const Me = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  profile: Profile.nullable(),
});
export type Me = z.infer<typeof Me>;

// Email and name are owned by the identity provider (Google), so they are not
// editable here.
export const MePatch = z
  .object({
    displayName: z.string().trim().max(100).nullable(),
    firstName: z.string().trim().max(100).nullable(),
    lastName: z.string().trim().max(100).nullable(),
    phone: z.string().trim().max(32).nullable(),
    gender: Gender.nullable(),
    birthday: IsoDate.nullable(),
    timezone: Timezone,
    reminderTime: ReminderTime.nullable(),
  })
  .partial()
  .strict()
  .refine(
    (o) => Object.values(o).some((v) => v !== undefined),
    "no fields to update",
  );
export type MePatch = z.infer<typeof MePatch>;

// Saved virtues: exactly three, in compass slot order (virtue1..virtue3).
export const UserVirtuesPut = z.object({
  virtues: z.array(VirtueName).length(3),
});
export type UserVirtuesPut = z.infer<typeof UserVirtuesPut>;

// GET /api/me/virtues: empty until the user saves (or onboards) their virtues.
export const UserVirtues = z.object({
  virtues: z.array(z.string()),
});
export type UserVirtues = z.infer<typeof UserVirtues>;
