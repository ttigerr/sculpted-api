import { z } from "zod";
import { IsoDate } from "./common";

export const Score = z.number().int().min(0).max(10);
export const VirtueName = z.string().trim().min(1).max(40);
// The app's UI caps notes at 250; the API allows headroom.
export const Note = z.string().max(500);

export const CompassEntry = z.object({
  id: z.number().int(),
  creationDate: IsoDate, // = entry_date, the user's local day
  virtue1: VirtueName,
  virtue1Score: Score,
  virtue1Note: Note.optional(), // omitted when null (app model: `?: string`)
  virtue2: VirtueName,
  virtue2Score: Score,
  virtue2Note: Note.optional(),
  virtue3: VirtueName,
  virtue3Score: Score,
  virtue3Note: Note.optional(),
  overallScore: z.number().int().min(0).max(100),
});
export type CompassEntry = z.infer<typeof CompassEntry>;

// Full-entry upsert keyed by (user, creationDate). `id` and `overallScore` are
// accepted for compatibility with app builds that echo them, and ignored: the
// database derives overall_score from the three scores.
export const CompassUpsert = z.object({
  id: z.number().optional(),
  creationDate: IsoDate,
  virtue1: VirtueName,
  virtue1Score: Score,
  virtue1Note: Note.nullish(),
  virtue2: VirtueName,
  virtue2Score: Score,
  virtue2Note: Note.nullish(),
  virtue3: VirtueName,
  virtue3Score: Score,
  virtue3Note: Note.nullish(),
  overallScore: z.number().optional(),
});
export type CompassUpsert = z.infer<typeof CompassUpsert>;

// Daily get-or-create: return the entry for `creationDate` (default: today in
// the user's profile timezone), creating it from the saved virtues if missing.
export const CompassEnsure = z.object({
  creationDate: IsoDate.optional(),
});
export type CompassEnsure = z.infer<typeof CompassEnsure>;

// Any of these keys in a POST /api/compass body makes it a full upsert.
export const COMPASS_UPSERT_KEYS = [
  "virtue1",
  "virtue2",
  "virtue3",
  "virtue1Score",
  "virtue2Score",
  "virtue3Score",
  "virtue1Note",
  "virtue2Note",
  "virtue3Note",
] as const;

export const CompassListQuery = z.object({
  fromDate: IsoDate,
  toDate: IsoDate.optional(),
});
export type CompassListQuery = z.infer<typeof CompassListQuery>;
