import "server-only";

import { count, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { products, taxRates } from "@/db/schema";
import { isUniqueViolation } from "@/server/db-errors";
import type { TaxRateInput } from "./schema";

// Only the fields the screen shows.
export type TaxRateRow = {
  id: string;
  nameTh: string;
  nameJa: string;
  ratePercentage: string;
  isActive: boolean;
  productCount: number;
};

export type TaxRateSnapshot = Omit<TaxRateRow, "productCount">;

export type TaxRateResult =
  | { ok: true; before: TaxRateSnapshot | null; after: TaxRateSnapshot }
  | { ok: false; error: "duplicate_rate" | "rate_locked" | "not_found" };

const snapshotColumns = {
  id: taxRates.id,
  nameTh: taxRates.nameTh,
  nameJa: taxRates.nameJa,
  ratePercentage: taxRates.ratePercentage,
  isActive: taxRates.isActive,
};

export async function listTaxRates(): Promise<TaxRateRow[]> {
  return db
    .select({ ...snapshotColumns, productCount: count(products.id) })
    .from(taxRates)
    .leftJoin(products, eq(products.taxRateId, taxRates.id))
    .groupBy(taxRates.id)
    .orderBy(desc(taxRates.ratePercentage));
}

export async function createTaxRate(input: TaxRateInput): Promise<TaxRateResult> {
  try {
    const [after] = await db
      .insert(taxRates)
      .values(input)
      .returning(snapshotColumns);
    return { ok: true, before: null, after };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "duplicate_rate" };
    throw error;
  }
}

// The percentage is locked once products use the rate, so past prices and
// receipts keep their meaning. Create a new rate instead.
export async function updateTaxRate(
  id: string,
  input: TaxRateInput,
): Promise<TaxRateResult> {
  try {
    return await db.transaction(async (tx): Promise<TaxRateResult> => {
      const [before] = await tx
        .select(snapshotColumns)
        .from(taxRates)
        .where(eq(taxRates.id, id))
        .for("update");
      if (!before) return { ok: false, error: "not_found" };

      if (Number(before.ratePercentage) !== Number(input.ratePercentage)) {
        const [usage] = await tx
          .select({ total: count() })
          .from(products)
          .where(eq(products.taxRateId, id));
        if (usage.total > 0) return { ok: false, error: "rate_locked" };
      }

      const [after] = await tx
        .update(taxRates)
        .set(input)
        .where(eq(taxRates.id, id))
        .returning(snapshotColumns);
      return { ok: true, before, after };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "duplicate_rate" };
    throw error;
  }
}
