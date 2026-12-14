import "server-only";

import { eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { categories, packNames, productPacks, products, stockMovements, taxRates } from "@/db/schema";
import { uniqueViolationName } from "@/server/db-errors";
import { roundQuantity } from "@/server/stock/schema";
import type { RawRow } from "./parse";
import { type ImportProduct, type PlanContext, type PlanRow, indexProducts, planImport, summarize } from "./plan";

type Executor = Pick<typeof db, "select">;

const normalize = (value: string) => value.normalize("NFKC").trim();

// The products the file refers to (by SKU, or by barcode on rows without a SKU), plus any
// product that owns a barcode the file mentions.
async function loadProducts(executor: Executor, rows: RawRow[], lock: boolean): Promise<ImportProduct[]> {
  const skus = new Set<string>();
  const barcodes = new Set<string>();
  for (const row of rows) {
    const sku = normalize(row.sku);
    if (sku) skus.add(sku);
    // Every barcode is loaded: a new product may not use one that is already taken.
    if (normalize(row.barcode)) barcodes.add(normalize(row.barcode));
    if (normalize(row.packBarcode ?? "")) barcodes.add(normalize(row.packBarcode ?? ""));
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
      standardPrice: products.standardPrice,
      stock: products.stockQuantity,
      soldByWeight: products.soldByWeight,
    })
    .from(products)
    .where(or(...conditions))
    // A fixed order, so two imports at once can't lock the same rows crosswise.
    .orderBy(products.id);
  return lock ? query.for("update") : query;
}

// The active tax rates and categories a new product may use.
async function loadContext(executor: Executor, canCreate: boolean, rows: RawRow[]): Promise<PlanContext> {
  const fileBarcodes = [...new Set(rows.flatMap((row) => [normalize(row.barcode), normalize(row.packBarcode ?? "")]).filter(Boolean))];
  const [rates, cats, packs, names] = await Promise.all([
    executor
      .select({ id: taxRates.id, ratePercentage: taxRates.ratePercentage, isDefault: taxRates.isDefault })
      .from(taxRates)
      .where(eq(taxRates.isActive, true)),
    executor
      .select({ id: categories.id, nameTh: categories.nameTh, nameJa: categories.nameJa })
      .from(categories)
      .where(eq(categories.isActive, true)),
    fileBarcodes.length > 0
      ? executor.select({ barcode: productPacks.barcode }).from(productPacks).where(inArray(productPacks.barcode, fileBarcodes))
      : Promise.resolve([] as { barcode: string | null }[]),
    executor
      .select({ id: packNames.id, nameTh: packNames.nameTh, nameJa: packNames.nameJa })
      .from(packNames)
      .where(eq(packNames.isActive, true)),
  ]);
  return {
    packNames: names,
    packBarcodes: new Set(packs.flatMap((pack) => (pack.barcode ? [pack.barcode] : []))),
    canCreate,
    taxRates: rates.map((rate) => ({ ...rate, ratePercentage: Number(rate.ratePercentage) })),
    categories: cats,
  };
}

// What the file would do right now. Nothing is changed.
export async function previewImport(rows: RawRow[], canCreate = false) {
  const [loaded, context] = await Promise.all([loadProducts(db, rows, false), loadContext(db, canCreate, rows)]);
  const plan = planImport(rows, indexProducts(loaded), context);
  return { plan, counts: summarize(plan) };
}

export type ApplyResult =
  | { ok: true; plan: PlanRow[]; applied: number; created: number; unchanged: number }
  // `conflict`: the plan had no problem but another person added the same SKU or barcode
  // at the same moment.
  | { ok: false; plan: PlanRow[]; conflict?: true };

// All or nothing. The products are locked and checked again against the stock as it is
// now (it may have changed since the preview); one problem and nothing is written. Each
// stock row becomes a normal stock movement, exactly like entering it by hand, and each
// new product is created like the Add product form does (opening stock included).
export async function applyImport(rows: RawRow[], actorId: string, canCreate = false): Promise<ApplyResult> {
  try {
    return await db.transaction(async (tx): Promise<ApplyResult> => {
      const [loaded, context] = await Promise.all([loadProducts(tx, rows, true), loadContext(tx, canCreate, rows)]);
      const plan = planImport(rows, indexProducts(loaded), context);
      if (plan.some((row) => row.status === "error")) return { ok: false, plan };

      const changes = plan.filter((row) => row.status === "ok");
      const movements: (typeof stockMovements.$inferInsert)[] = [];

      for (const row of changes) {
        if (row.newProduct) {
          const { pack, ...fields } = row.newProduct;
          const [created] = await tx
            .insert(products)
            .values({ ...fields, isActive: true, stockQuantity: row.after! })
            .returning({ id: products.id });
          row.createdId = created.id;
          if (pack) {
            await tx.insert(productPacks).values({
              productId: created.id,
              packNameId: pack.packNameId,
              contents: pack.contents,
              price: pack.price,
              barcode: pack.barcode,
            });
          }
          if (row.after! > 0) {
            movements.push({
              productId: created.id,
              quantityChange: row.after!,
              quantityAfter: row.after!,
              reason: "stock_in",
              note: row.note ?? "Opening stock",
              createdBy: actorId,
            });
          }
          continue;
        }
        await tx.update(products).set({ stockQuantity: row.after! }).where(eq(products.id, row.product!.id));
        movements.push({
          productId: row.product!.id,
          quantityChange: roundQuantity(row.after! - row.before!),
          quantityAfter: row.after!,
          reason: row.mode!,
          note: row.note,
          createdBy: actorId,
        });
      }
      if (movements.length > 0) await tx.insert(stockMovements).values(movements);

      const created = changes.filter((row) => row.newProduct).length;
      return { ok: true, plan, applied: changes.length, created, unchanged: plan.length - changes.length };
    });
  } catch (error) {
    // Someone else added the same SKU or barcode between the check and the save.
    if (uniqueViolationName(error) !== null) {
      const plan = planImport(rows, indexProducts(await loadProducts(db, rows, false)), await loadContext(db, canCreate, rows));
      return { ok: false, plan, conflict: true };
    }
    throw error;
  }
}
