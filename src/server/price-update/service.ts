import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { customerGroups, productGroupPrices, productPackGroupPrices, productPacks, products, taxRates } from "@/db/schema";
import type { MessageCode } from "@/server/messages";
import type { PriceAccess } from "./access";
import type { PriceFile } from "./parse";
import { type PriceContext, type PricePlanRow, type PriceProduct, planPriceUpdate, summarizePrices, unknownGroups } from "./plan";

type Executor = Pick<typeof db, "select">;


const normalize = (value: string) => value.normalize("NFKC").trim();

async function load(executor: Executor, file: PriceFile, lock: boolean) {
  const skus = [...new Set(file.rows.map((row) => normalize(row.sku).toLowerCase()).filter(Boolean))];
  const query = skus.length === 0
    ? Promise.resolve([])
    : (() => {
        const select = executor
          .select({
            id: products.id,
            sku: products.sku,
            nameTh: products.nameTh,
            nameJa: products.nameJa,
            taxRateId: products.taxRateId,
            standardPrice: products.standardPrice,
            costPrice: products.costPrice,
          })
          .from(products)
          .where(and(eq(products.isActive, true), inArray(sql`lower(${products.sku})`, skus)))
          // A fixed order, so two updates at once can't lock the same rows crosswise.
          .orderBy(products.id);
        return lock ? select.for("update") : select;
      })();

  const [found, rates, groups] = await Promise.all([
    query,
    executor.select({ id: taxRates.id, ratePercentage: taxRates.ratePercentage, isActive: taxRates.isActive }).from(taxRates),
    executor.select({ id: customerGroups.id, name: customerGroups.name }).from(customerGroups),
  ]);
  const ids = found.map((row) => row.id);
  const [packs, groupPrices, packGroupPrices] = ids.length === 0
    ? [[], [], []]
    : await Promise.all([
        executor.select({ id: productPacks.id, productId: productPacks.productId, price: productPacks.price }).from(productPacks).where(inArray(productPacks.productId, ids)),
        executor
          .select({ productId: productGroupPrices.productId, groupId: productGroupPrices.customerGroupId, price: productGroupPrices.price })
          .from(productGroupPrices)
          .where(inArray(productGroupPrices.productId, ids)),
        executor
          .select({ packId: productPackGroupPrices.packId, groupId: productPackGroupPrices.customerGroupId, price: productPackGroupPrices.price })
          .from(productPackGroupPrices)
          .innerJoin(productPacks, eq(productPacks.id, productPackGroupPrices.packId))
          .where(inArray(productPacks.productId, ids)),
      ]);

  const bySku = new Map<string, PriceProduct>();
  for (const row of found) {
    const pack = packs.find((entry) => entry.productId === row.id);
    bySku.set(row.sku.toLowerCase(), {
      ...row,
      pack: pack
        ? { id: pack.id, price: pack.price, groupPrices: new Map(packGroupPrices.filter((entry) => entry.packId === pack.id).map((entry) => [entry.groupId, entry.price])) }
        : null,
      groupPrices: new Map(groupPrices.filter((entry) => entry.productId === row.id).map((entry) => [entry.groupId, entry.price])),
    });
  }
  const allRates = rates.map((rate) => ({ id: rate.id, ratePercentage: Number(rate.ratePercentage), isActive: rate.isActive }));
  const context: PriceContext = {
    taxRates: allRates.filter((rate) => rate.isActive),
    allTaxRates: allRates,
    groups,
  };
  return { bySku, context };
}

export type PriceProblem = { ok: false; error: MessageCode; detail?: string };

// Problems with the file as a whole (the columns it has), before any row is looked at.
function fileProblem(file: PriceFile, context: PriceContext, access: PriceAccess): PriceProblem | null {
  if (file.has.cost && !access.cost) return { ok: false, error: "price_update_cost_denied" };
  if (file.has.taxRate && !access.tax) return { ok: false, error: "price_update_tax_denied" };
  const unknown = unknownGroups(file, context);
  if (unknown.length > 0) return { ok: false, error: "price_update_group_unknown", detail: unknown.join(", ") };
  return null;
}

// What the file would do right now. Nothing is changed.
export async function previewPrices(file: PriceFile, access: PriceAccess): Promise<PriceProblem | { ok: true; plan: PricePlanRow[]; counts: ReturnType<typeof summarizePrices> }> {
  const { bySku, context } = await load(db, file, false);
  const problem = fileProblem(file, context, access);
  if (problem) return problem;
  const plan = planPriceUpdate(file, bySku, context);
  return { ok: true, plan, counts: summarizePrices(plan) };
}

export type ApplyPricesResult =
  | PriceProblem
  | { ok: true; plan: PricePlanRow[]; applied: number; unchanged: number }
  | { ok: false; plan: PricePlanRow[] };

// All or nothing. The products are locked and the file is checked again against the prices as they are now
// (they may have changed since the preview); one problem and nothing is written.
export async function applyPrices(file: PriceFile, access: PriceAccess): Promise<ApplyPricesResult> {
  return db.transaction(async (tx): Promise<ApplyPricesResult> => {
    const { bySku, context } = await load(tx, file, true);
    const problem = fileProblem(file, context, access);
    if (problem) return problem;
    const plan = planPriceUpdate(file, bySku, context);
    if (plan.some((row) => row.status === "error")) return { ok: false, plan };

    const changed = plan.filter((row) => row.status === "ok");
    for (const row of changed) {
      const patch: Partial<typeof products.$inferInsert> = {};
      for (const change of row.changes) {
        if (change.field === "taxRate") patch.taxRateId = change.taxRateId;
        else if (change.field === "price") patch.standardPrice = change.after;
        else if (change.field === "cost") patch.costPrice = change.after;
        else if (change.field === "packPrice") await tx.update(productPacks).set({ price: change.after }).where(eq(productPacks.id, change.packId));
        else if (change.field === "packGroupPrice") {
          await tx
            .insert(productPackGroupPrices)
            .values({ packId: change.packId, customerGroupId: change.groupId, price: change.after })
            .onConflictDoUpdate({ target: [productPackGroupPrices.packId, productPackGroupPrices.customerGroupId], set: { price: change.after, updatedAt: new Date() } });
        } else {
          await tx
            .insert(productGroupPrices)
            .values({ productId: row.product!.id, customerGroupId: change.groupId, price: change.after })
            .onConflictDoUpdate({ target: [productGroupPrices.productId, productGroupPrices.customerGroupId], set: { price: change.after, updatedAt: new Date() } });
        }
      }
      // Always touched, so an edit page that is already open shows the new prices when reopened.
      await tx.update(products).set({ ...patch, updatedAt: new Date() }).where(eq(products.id, row.product!.id));
    }
    return { ok: true, plan, applied: changed.length, unchanged: plan.length - changed.length };
  });
}
