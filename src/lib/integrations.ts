import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { PROVIDERS, providerInterests } from "@/db/schema/provider-interests";
import type { Integrations, Provider } from "@/contract";

export async function getIntegrations(userId: string): Promise<Integrations> {
  const rows = await db
    .select({
      provider: providerInterests.provider,
      interested: providerInterests.interested,
    })
    .from(providerInterests)
    .where(eq(providerInterests.userId, userId));
  return {
    // Any row means the user has answered, even if they declined everything.
    answered: rows.length > 0,
    interested: PROVIDERS.filter((provider) =>
      rows.some((r) => r.provider === provider && r.interested),
    ),
  };
}

export async function putIntegrations(
  userId: string,
  interested: Provider[],
): Promise<Integrations> {
  // One statement covering every provider is atomic by itself; neon-http has no
  // transactions.
  await db
    .insert(providerInterests)
    .values(
      PROVIDERS.map((provider) => ({
        userId,
        provider,
        interested: interested.includes(provider),
      })),
    )
    .onConflictDoUpdate({
      target: [providerInterests.userId, providerInterests.provider],
      // $onUpdate does not fire inside ON CONFLICT, so set updatedAt here.
      set: { interested: sql`excluded.interested`, updatedAt: new Date() },
    });
  return getIntegrations(userId);
}
