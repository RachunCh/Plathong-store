import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { storeSettings } from "@/db/schema";
import type { StoreSettingsInput } from "./schema";

// What is printed on receipts and shown on the settings screen.
export type StoreDetails = {
  companyNameJa: string;
  companyNameEn: string;
  postalCode: string;
  addressJa: string;
  addressEn: string;
  phone: string;
  email: string | null;
  tNumber: string | null;
};

const columns = {
  companyNameJa: storeSettings.companyNameJa,
  companyNameEn: storeSettings.companyNameEn,
  postalCode: storeSettings.postalCode,
  addressJa: storeSettings.addressJa,
  addressEn: storeSettings.addressEn,
  phone: storeSettings.phone,
  email: storeSettings.email,
  tNumber: storeSettings.tNumber,
};

export async function getStoreDetails(): Promise<StoreDetails | null> {
  const [row] = await db.select(columns).from(storeSettings).where(eq(storeSettings.id, 1));
  return row ?? null;
}

export async function getStoreSettingsForForm(): Promise<(StoreDetails & { updatedAt: string }) | null> {
  const [row] = await db
    .select({ ...columns, updatedAt: storeSettings.updatedAt })
    .from(storeSettings)
    .where(eq(storeSettings.id, 1));
  return row ? { ...row, updatedAt: row.updatedAt.toISOString() } : null;
}

export type SaveSettingsResult =
  | { ok: true; before: StoreDetails | null; after: StoreDetails }
  | { ok: false };

// Changes the one settings row (creating it if a database somehow has none).
export async function saveStoreSettings(input: StoreSettingsInput): Promise<SaveSettingsResult> {
  return db.transaction(async (tx): Promise<SaveSettingsResult> => {
    const [before] = await tx.select(columns).from(storeSettings).where(eq(storeSettings.id, 1)).for("update");
    const [after] = await tx
      .insert(storeSettings)
      .values({ id: 1, ...input })
      .onConflictDoUpdate({ target: storeSettings.id, set: input })
      .returning(columns);
    return { ok: true, before: before ?? null, after };
  });
}
