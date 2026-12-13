import "server-only";

import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, saleItems, sales, stockMovements } from "@/db/schema";
import { roundQuantity } from "@/server/stock/schema";

// What the cancel screen shows: the sale and what goes back on the shelf.
export type CancelDetail = {
  id: string;
  receiptNumber: string;
  status: "completed" | "cancelled";
  total: number;
  isDelivery: boolean;
  deliveryStatus: "preparing" | "shipped" | "delivered" | null;
  items: { id: string; sku: string; nameTh: string; nameJa: string; quantity: number; soldByWeight: boolean }[];
};

export async function getCancelDetail(id: string): Promise<CancelDetail | null> {
  const [sale] = await db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      status: sales.status,
      total: sales.total,
      fulfillment: sales.fulfillment,
      deliveryStatus: sales.deliveryStatus,
    })
    .from(sales)
    .where(eq(sales.id, id));
  if (!sale) return null;
  const items = await db
    .select({
      id: saleItems.id,
      sku: saleItems.sku,
      nameTh: saleItems.nameTh,
      nameJa: saleItems.nameJa,
      // What goes back on the shelf: for a pack line, the packs times what is in each.
      quantity: sql<number>`(${saleItems.quantity} * coalesce(${saleItems.packContents}, 1))::float8`,
      soldByWeight: sql<boolean>`(${saleItems.soldByWeight} or coalesce(${saleItems.packInKg}, false))`,
    })
    .from(saleItems)
    .where(eq(saleItems.saleId, id))
    .orderBy(saleItems.position);
  return {
    id: sale.id,
    receiptNumber: sale.receiptNumber,
    status: sale.status as CancelDetail["status"],
    total: sale.total,
    isDelivery: sale.fulfillment === "delivery",
    deliveryStatus: sale.deliveryStatus as CancelDetail["deliveryStatus"],
    items,
  };
}

export type CancelResult =
  | { ok: true; receiptNumber: string; total: number; returns: string }
  | {
      ok: false;
      error: "not_found" | "sale_already_cancelled" | "sale_already_shipped" | "cancel_stock_conflict";
    };

// Cancels a sale: it stays on record (never deleted) marked cancelled with who, when and why,
// and every line goes back into stock as a normal "return" stock movement, all in one
// transaction. A delivery that has left the shop must first be set back to "preparing" (the
// parcel came back), so stock is never "returned" for goods that are still out.
export async function cancelSale(args: {
  id: string;
  reason: string;
  actorId: string;
  now?: Date;
}): Promise<CancelResult> {
  const { id, reason, actorId, now = new Date() } = args;
  try {
    return await db.transaction(async (tx): Promise<CancelResult> => {
      // The sale row is locked first, so two people cancelling at once can't both return the stock.
      const [sale] = await tx
        .select({
          receiptNumber: sales.receiptNumber,
          status: sales.status,
          total: sales.total,
          fulfillment: sales.fulfillment,
          deliveryStatus: sales.deliveryStatus,
        })
        .from(sales)
        .where(eq(sales.id, id))
        .for("update");
      if (!sale) return { ok: false, error: "not_found" };
      if (sale.status === "cancelled") return { ok: false, error: "sale_already_cancelled" };
      if (sale.fulfillment === "delivery" && sale.deliveryStatus !== "preparing") {
        return { ok: false, error: "sale_already_shipped" };
      }

      const items = await tx
        .select({
          productId: saleItems.productId,
          sku: saleItems.sku,
          // A pack line returns the packs times what is in each, in the product's own unit.
          quantity: sql<number>`(${saleItems.quantity} * coalesce(${saleItems.packContents}, 1))::float8`,
        })
        .from(saleItems)
        .where(eq(saleItems.saleId, id))
        .orderBy(saleItems.productId);

      // A fixed order, so two cancellations can't lock products crosswise.
      const locked = await tx
        .select({ id: products.id, stock: products.stockQuantity })
        .from(products)
        .where(inArray(products.id, items.map((item) => item.productId)))
        .orderBy(products.id)
        .for("update");
      const stock = new Map(locked.map((row) => [row.id, row.stock]));

      // A product can be on two lines (loose units and a pack): it gets back what both took, in one movement.
      const returning = new Map<string, number>();
      for (const item of items) {
        returning.set(item.productId, roundQuantity((returning.get(item.productId) ?? 0) + item.quantity));
      }

      for (const [productId, quantity] of returning) {
        const after = roundQuantity((stock.get(productId) ?? 0) + quantity);
        await tx.update(products).set({ stockQuantity: after }).where(eq(products.id, productId));
        await tx.insert(stockMovements).values({
          productId,
          quantityChange: quantity,
          quantityAfter: after,
          reason: "return",
          note: `Cancelled ${sale.receiptNumber}`,
          createdBy: actorId,
        });
      }

      await tx
        .update(sales)
        .set({ status: "cancelled", cancelledAt: now, cancelledBy: actorId, cancelReason: reason })
        .where(eq(sales.id, id));

      return {
        ok: true,
        receiptNumber: sale.receiptNumber,
        total: sale.total,
        returns: items.map((item) => `${item.sku}:${item.quantity}`).join(","),
      };
    });
  } catch (error) {
    // The database refuses whole-number stock for a product that is no longer sold by weight.
    if ((error as { cause?: { code?: string }; code?: string }).code === "23514" || (error as { cause?: { code?: string } }).cause?.code === "23514") {
      return { ok: false, error: "cancel_stock_conflict" };
    }
    throw error;
  }
}
