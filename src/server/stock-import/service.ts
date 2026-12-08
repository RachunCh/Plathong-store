import "server-only";

import { eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { products, stockMovements } from "@/db/schema";
import { roundQuantity } from "@/server/stock/schema";
import type { RawRow } from "./parse";
import { type ImportProduct, type PlanRow, indexProducts, planImport, summarize } from "./plan";

type Executor = Pick<typeof db, "select">;

const normalize = (value: string) => value.normalize("NFKC").trim();

// The products the file refers to (by SKU, or by barcode on rows without a SKU).
async function loadProducts(executor: Executor, rows: RawRow[], lock: boolean): Promise<ImportProduct[]> {
  const skus = new Set<string>();
  const barcodes = new Set<string>();
  for (const row of rows) {
    const sku = normalize(row.sku);
    if (sku) skus.add(sku);
    else if (normalize(row.barcode)) barcodes.add(normalize(row.barcode));
  }

  const conditions: SQL[] = [];
  if (skus.size > 0) {
    conditions.push(inArray(products.sku, [...skus]));
    conditions.push(inArray(sql`lower(${products.sku})`, [...skus].map((sku) => sku.toLowerCase())));
  }
  if (barcodes.size > 0) conditions.push(inArray(products.barcode, [...barcodes]));
  if (conditions.length === 0) return [];

  const query = executor
    .select({
      id: products.id,
      sku: products.sku,
      barcode: products.barcode,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      stock: products.stockQuantity,
      soldByWeight: products.soldByWeight,
    })
    .from(products)
    .where(or(...conditions))
    // A fixed order, so two imports at once can't lock the same rows crosswise.
    .orderBy(products.id);
  return lock ? query.for("update") : query;
}

// What the file would do right now. Nothing is changed.
export async function previewImport(rows: RawRow[]) {
  const plan = planImport(rows, indexProducts(await loadProducts(db, rows, false)));
  return { plan, counts: summarize(plan) };
}

export type ApplyResult =
  | { ok: true; plan: PlanRow[]; applied: number; unchanged: number }
  | { ok: false; plan: PlanRow[] };

// All or nothing. The products are locked and checked again against the stock as it is
// now (it may have changed since the preview); one problem and nothing is written. Each
// row becomes a normal stock movement, exactly like entering it by hand.
export async function applyImport(rows: RawRow[], actorId: string): Promise<ApplyResult> {
  return db.transaction(async (tx): Promise<ApplyResult> => {
    const plan = planImport(rows, indexProducts(await loadProducts(tx, rows, true)));
    if (plan.some((row) => row.status === "error")) return { ok: false, plan };

    const changes = plan.filter((row) => row.status === "ok");
    for (const row of changes) {
      await tx
        .update(products)
        .set({ stockQuantity: row.after! })
        .where(eq(products.id, row.product!.id));
    }
    if (changes.length > 0) {
      await tx.insert(stockMovements).values(
        changes.map((row) => ({
          productId: row.product!.id,
          quantityChange: roundQuantity(row.after! - row.before!),
          quantityAfter: row.after!,
          reason: row.mode!,
          note: row.note,
          createdBy: actorId,
        })),
      );
    }
    return { ok: true, plan, applied: changes.length, unchanged: plan.length - changes.length };
  });
}
