import "server-only";

import { count, desc, eq, sql } from "drizzle-orm";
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
  // The rate a new product starts with.
  isDefault: boolean;
  productCount: number;
};

export type TaxRateSnapshot = Omit<TaxRateRow, "productCount">;

export type TaxRateResult =
  | { ok: true; before: TaxRateSnapshot | null; after: TaxRateSnapshot }
  | {
      ok: false;
      error:
        | "duplicate_rate"
        | "rate_locked"
        | "not_found"
        | "default_rate_inactive";
    };

const snapshotColumns = {
  id: taxRates.id,
  nameTh: taxRates.nameTh,
  nameJa: taxRates.nameJa,
  ratePercentage: taxRates.ratePercentage,
  isActive: taxRates.isActive,
  isDefault: taxRates.isDefault,
};

// The percentages of the active tax rates, highest first: the register always offers a discount box for each.
export async function listActiveRatePercentages(): Promise<number[]> {
  const rows = await db
    .select({ ratePercentage: taxRates.ratePercentage })
    .from(taxRates)
    .where(eq(taxRates.isActive, true))
    .orderBy(desc(taxRates.ratePercentage));
  return rows.map((row) => Number(row.ratePercentage));
}

export async function listTaxRates(): Promise<TaxRateRow[]> {
  return db
    .select({ ...snapshotColumns, productCount: count(products.id) })
    .from(taxRates)
    .leftJoin(products, eq(products.taxRateId, taxRates.id))
    .groupBy(taxRates.id)
    .orderBy(desc(taxRates.ratePercentage));
}

// One rate for the edit page, with how many products use it (the percentage is
// locked once any do) and `updatedAt` so the form starts fresh after each save.
export async function getTaxRate(
  id: string,
): Promise<(TaxRateRow & { updatedAt: string }) | null> {
  const [row] = await db
    .select({
      ...snapshotColumns,
      productCount: sql<number>`(select count(*)::int from products p where p.tax_rate_id = tax_rates.id)`,
      updatedAt: taxRates.updatedAt,
    })
    .from(taxRates)
    .where(eq(taxRates.id, id));
  return row ? { ...row, updatedAt: row.updatedAt.toISOString() } : null;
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

      // The default rate stays active; pick another default first.
      if (before.isDefault && !input.isActive) {
        return { ok: false, error: "default_rate_inactive" };
      }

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

export type SetDefaultResult =
  | {
      ok: true;
      before: TaxRateSnapshot | null;
      after: TaxRateSnapshot;
    }
  | { ok: false; error: "not_found" | "default_rate_inactive" };

// Makes one active rate the default for new products (the previous default is
// cleared in the same transaction, so there is always at most one).
export async function setDefaultTaxRate(id: string): Promise<SetDefaultResult> {
  return db.transaction(async (tx): Promise<SetDefaultResult> => {
    const [target] = await tx
      .select(snapshotColumns)
      .from(taxRates)
      .where(eq(taxRates.id, id))
      .for("update");
    if (!target) return { ok: false, error: "not_found" };
    if (!target.isActive) return { ok: false, error: "default_rate_inactive" };

    const [before] = await tx
      .select(snapshotColumns)
      .from(taxRates)
      .where(eq(taxRates.isDefault, true))
      .for("update");
    if (before?.id === id) return { ok: true, before, after: target };

    await tx
      .update(taxRates)
      .set({ isDefault: false })
      .where(eq(taxRates.isDefault, true));
    const [after] = await tx
      .update(taxRates)
      .set({ isDefault: true })
      .where(eq(taxRates.id, id))
      .returning(snapshotColumns);
    return { ok: true, before: before ?? null, after };
  });
}
