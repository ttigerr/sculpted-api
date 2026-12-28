import { z } from "zod";

export const Provider = z.enum(["garmin", "coros"]);
export type Provider = z.infer<typeof Provider>;

// The device vendors the user wants to connect; empty means "none" (skipped).
// Records interest only: nothing connects to a vendor.
export const IntegrationsPut = z
  .object({
    interested: z.array(Provider),
  })
  .strict();
export type IntegrationsPut = z.infer<typeof IntegrationsPut>;

// `answered` is false until the user's first PUT.
export const Integrations = z.object({
  answered: z.boolean(),
  interested: z.array(Provider),
});
export type Integrations = z.infer<typeof Integrations>;
