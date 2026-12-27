import "server-only";

import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, saleDiscounts, saleFees, saleParcels, saleItems, saleRevisions, saleTaxLines, sales, stockMovements } from "@/db/schema";
import { roundQuantity } from "@/server/stock/schema";
import type { Discount } from "./calc";
import { type CheckoutError, type Shortage, prepareRequest, priceSale, writeSaleLines } from "./checkout";
import { loadProducts } from "./cart";
import type { Carrier, FeeCode, ParcelInput } from "./delivery";
import type { FreeReason } from "./free";
import type { LineRequest } from "./lines";
import { type SetRequest, loadSets } from "./sets";

export type EditInput = {
  saleId: string;
  // The whole new order: every line it should have now (the old lines are replaced), priced again
  // by the server at today's prices. There are never prices in this request.
  lines: LineRequest[];
  // The sets the order should hold now (each set and how many of it).
  sets?: SetRequest[];
  discount: Discount;
  // Why a discount was given (required when there is one).
  discountNote?: string;
  // The note printed on the A4 delivery note (empty removes it).
  printNote?: string;
  fees: { code: FeeCode; amount: number }[];
  // The parcels the order should have now (the old ones are replaced).
  parcels?: ParcelInput[];
  free?: FreeReason | null;
  actorId: string;
  now?: Date;
};

export type EditError = CheckoutError | "not_found" | "sale_not_editable";

export type EditResult =
  | {
      ok: true;
      receiptNumber: string;
      revision: number;
      before: { total: number; lines: string };
      after: { total: number; lines: string };
      freeLines: number;
    }
  | { ok: false; error: EditError; shortages?: Shortage[]; productId?: string };

const failure = (error: EditError, extra: { shortages?: Shortage[]; productId?: string } = {}): EditResult => ({ ok: false, error, ...extra });

// "SKU:qty,SKU:qty" for the audit log.
const describe = (lines: { sku: string; quantity: number; packNameJa?: string | null; free?: boolean; setNameJa?: string | null }[]) =>
  lines.map((line) => `${line.sku}${line.packNameJa ? `(${line.packNameJa})` : ""}${line.free ? "[free]" : ""}${line.setNameJa ? `[set ${line.setNameJa}]` : ""}:${line.quantity}`).join(",");

// Changes the items of a cash-on-delivery order that has not shipped. In one transaction: the version
// as it is now is saved in sale_revisions, the old lines go back into stock, the new lines are priced
// and checked and come out of stock, and the order's lines, amounts and tax are replaced. The order keeps its
// id and receipt number; its revision counts up. The database only allows this for such an order (and only
// when this code names it with `app.sale_edit`), so a mistake elsewhere can never edit another sale.
export async function editSale(input: EditInput): Promise<EditResult> {
  return db.transaction(async (tx): Promise<EditResult> => {
    // The order is locked first (like cancelling), so two edits, a cancel or a shipping update can't mix.
    const [sale] = await tx
      .select({
        id: sales.id,
        receiptNumber: sales.receiptNumber,
        status: sales.status,
        paymentMethod: sales.paymentMethod,
        deliveryStatus: sales.deliveryStatus,
        customerId: sales.customerId,
        subtotal: sales.subtotal,
        discountType: sales.discountType,
        discountValue: sales.discountValue,
        discountAmount: sales.discountAmount,
        discountNote: sales.discountNote,
        printNote: sales.printNote,
        total: sales.total,
        freeReason: sales.freeReason,
        freeNote: sales.freeNote,
        revision: sales.revision,
        deliveryName: sales.deliveryName,
        deliveryPhone: sales.deliveryPhone,
        deliveryPostalCode: sales.deliveryPostalCode,
        deliveryAddress: sales.deliveryAddress,
        carrier: sales.carrier,
      })
      .from(sales)
      .where(eq(sales.id, input.saleId))
      .for("update");
    if (!sale) return failure("not_found");
    if (sale.status !== "completed" || sale.paymentMethod !== "cod" || sale.deliveryStatus !== "preparing") {
      return failure("sale_not_editable");
    }

    // The delivery stays as it is; the request is checked like a new cash-on-delivery order.
    const checked = prepareRequest({
      lines: input.lines,
      sets: input.sets,
      discount: input.discount,
      discountNote: input.discountNote,
      free: input.free,
      fees: input.fees,
      parcels: input.parcels,
      paymentMethod: "cod",
      fulfillment: {
        type: "delivery",
        recipient: {
          name: sale.deliveryName ?? "",
          phone: sale.deliveryPhone ?? "",
          postalCode: sale.deliveryPostalCode ?? "",
          address: sale.deliveryAddress ?? "",
        },
        carrier: (sale.carrier ?? "other") as Carrier,
      },
    });
    if (!checked.ok) {
      const refusal = checked.result;
      return refusal.ok ? failure("invalid_quantity") : failure(refusal.error, { shortages: refusal.shortages, productId: refusal.productId });
    }
    const { prepared } = checked;

    const oldItems = await tx
      .select({
        productId: saleItems.productId,
        sku: saleItems.sku,
        quantity: saleItems.quantity,
        packContents: saleItems.packContents,
        packNameJa: saleItems.packNameJa,
        priceSource: saleItems.priceSource,
        setNameJa: saleItems.setNameJa,
      })
      .from(saleItems)
      .where(eq(saleItems.saleId, sale.id))
      .orderBy(asc(saleItems.position));
    // What the old lines took out of each product, in thousandths (a pack line takes its contents).
    const oldUsed = new Map<string, number>();
    for (const item of oldItems) {
      const milli = Math.round(item.quantity * (item.packContents ?? 1) * 1000);
      oldUsed.set(item.productId, (oldUsed.get(item.productId) ?? 0) + milli);
    }

    // Every product touched, old or new, is locked in one go (a fixed order), so the stock below is exact.
    const newSets = await loadSets(tx, prepared.sets.map((set) => set.setId));
    const touched = [...new Set([...oldUsed.keys(), ...prepared.productIds, ...[...newSets.values()].flatMap((set) => set.items.map((item) => item.productId))])];
    const lockedBefore = await loadProducts(tx, touched, true);

    const priced = await priceSale(tx, prepared, {
      customerId: sale.customerId,
      discount: input.discount,
      giveBack: new Map([...oldUsed].map(([productId, milli]) => [productId, milli / 1000])),
    });
    if (!priced.ok) {
      const refusal = priced.result;
      return refusal.ok ? failure("invalid_quantity") : failure(refusal.error, { shortages: refusal.shortages, productId: refusal.productId });
    }
    const { lines, calculation, feeRate, usedMilli, anyFree, freeNote, discountNote } = priced;

    // The version as it is now, kept before it is replaced.
    const [oldFees, oldTax, oldDiscounts, oldParcels] = await Promise.all([
      tx.select().from(saleFees).where(eq(saleFees.saleId, sale.id)).orderBy(asc(saleFees.position)),
      tx.select().from(saleTaxLines).where(eq(saleTaxLines.saleId, sale.id)),
      tx.select().from(saleDiscounts).where(eq(saleDiscounts.saleId, sale.id)),
      tx.select().from(saleParcels).where(eq(saleParcels.saleId, sale.id)).orderBy(asc(saleParcels.position)),
    ]);
    const oldLinesFull = await tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(asc(saleItems.position));
    await tx.insert(saleRevisions).values({
      saleId: sale.id,
      revision: sale.revision,
      editedBy: input.actorId,
      editedAt: input.now ?? new Date(),
      snapshot: {
        subtotal: sale.subtotal,
        discountType: sale.discountType,
        discountValue: sale.discountValue,
        discountAmount: sale.discountAmount,
        discountNote: sale.discountNote,
        printNote: sale.printNote,
        discounts: oldDiscounts.map((entry) => ({ taxRatePercentage: entry.taxRatePercentage, type: entry.type, value: entry.value, amount: entry.amount })),
        total: sale.total,
        freeReason: sale.freeReason,
        freeNote: sale.freeNote,
        items: oldLinesFull.map((item) => ({
          sku: item.sku, nameTh: item.nameTh, nameJa: item.nameJa, quantity: item.quantity, soldByWeight: item.soldByWeight,
          packNameTh: item.packNameTh, packNameJa: item.packNameJa, packContents: item.packContents, packInKg: item.packInKg,
          setNameTh: item.setNameTh, setNameJa: item.setNameJa, setCount: item.setCount,
          unitPrice: item.unitPrice, priceSource: item.priceSource, lineTotal: item.lineTotal, taxRatePercentage: item.taxRatePercentage,
        })),
        parcels: oldParcels.map((parcel) => ({ kind: parcel.kind, deliveryFee: parcel.deliveryFee, extraFee: parcel.extraFee })),
        fees: oldFees.map((fee) => ({ code: fee.code, nameTh: fee.nameTh, nameJa: fee.nameJa, amount: fee.amount, taxRatePercentage: fee.taxRatePercentage })),
        taxLines: oldTax.map((line) => ({ taxRatePercentage: line.taxRatePercentage, taxableIncl: line.taxableIncl, taxAmount: line.taxAmount })),
      },
    });

    // Names this sale for the database protections, for this transaction only.
    await tx.execute(sql`select set_config('app.sale_edit', ${sale.id}, true)`);
    await tx.delete(saleItems).where(eq(saleItems.saleId, sale.id));
    await tx.delete(saleFees).where(eq(saleFees.saleId, sale.id));
    await tx.delete(saleParcels).where(eq(saleParcels.saleId, sale.id));
    await tx.delete(saleTaxLines).where(eq(saleTaxLines.saleId, sale.id));
    await tx.delete(saleDiscounts).where(eq(saleDiscounts.saleId, sale.id));

    const revision = sale.revision + 1;
    await tx
      .update(sales)
      .set({
        subtotal: calculation.subtotal,
        discountType: calculation.discountAmount > 0 ? "amount" : "none",
        discountValue: calculation.discountAmount,
        discountAmount: calculation.discountAmount,
        discountNote: calculation.discounts.length > 0 ? discountNote : null,
        printNote: input.printNote?.trim() || null,
        total: calculation.total,
        freeReason: anyFree ? input.free!.reason : null,
        freeNote: anyFree ? freeNote : null,
        revision,
        revisedAt: input.now ?? new Date(),
        revisedBy: input.actorId,
      })
      .where(eq(sales.id, sale.id));
    await writeSaleLines(tx, sale.id, { lines, fees: prepared.fees, parcels: prepared.parcels, feeRate, calculation });

    // Stock: only the difference between what the old lines took and what the new ones take.
    for (const productId of touched) {
      const product = lockedBefore.get(productId);
      if (!product) continue;
      const net = ((usedMilli.get(productId) ?? 0) - (oldUsed.get(productId) ?? 0)) / 1000;
      if (net === 0) continue;
      const after = roundQuantity(product.stock - net);
      await tx.update(products).set({ stockQuantity: after }).where(eq(products.id, productId));
      await tx.insert(stockMovements).values({
        productId,
        quantityChange: -net,
        quantityAfter: after,
        reason: net > 0 ? "sale" : "return",
        note: `Edited ${sale.receiptNumber}`,
        createdBy: input.actorId,
      });
    }

    return {
      ok: true,
      receiptNumber: sale.receiptNumber,
      revision,
      before: { total: sale.total, lines: describe(oldItems.map((item) => ({ ...item, free: item.priceSource === "free" }))) },
      after: {
        total: calculation.total,
        lines: describe(lines.map((line) => ({ sku: line.product.sku, quantity: line.quantity, packNameJa: line.pack?.nameJa, free: line.free, setNameJa: line.set?.nameJa }))),
      },
      freeLines: lines.filter((line) => line.free).length,
    };
  });
}
