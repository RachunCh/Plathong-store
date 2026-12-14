import "server-only";

import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { products, stockMovements } from "@/db/schema";
import { MAX_STOCK, roundQuantity } from "./schema";

// The most products one stock receipt can hold.
export const MAX_RECEIVE_LINES = 500;

export type ReceiveLine = { productId: string; quantity: number };

export type ReceivedLine = { productId: string; sku: string; before: number; after: number; change: number };

export type ReceiveError = "too_many_lines" | "empty" | "invalid_quantity" | "duplicate_product" | "not_found" | "whole_quantity_only" | "stock_too_large";

export type ReceiveResult =
  | { ok: true; lines: ReceivedLine[] }
  | { ok: false; error: ReceiveError; productId?: string };

// Adds each quantity to the stock of its product (a "stock in"), all in one transaction: the products
// are locked in a fixed order, every change is written to the stock history, and if anything is wrong
// nothing at all is saved. Only products sold by weight may receive decimals (up to 3).
export async function receiveStock(args: { lines: ReceiveLine[]; note: string | null; actorId: string }): Promise<ReceiveResult> {
  const { lines, note, actorId } = args;
  if (lines.length === 0) return { ok: false, error: "empty" };
  if (lines.length > MAX_RECEIVE_LINES) return { ok: false, error: "too_many_lines" };
  const ids = new Set<string>();
  for (const line of lines) {
    if (!Number.isFinite(line.quantity) || line.quantity < 0.001 || roundQuantity(line.quantity) !== line.quantity) {
      return { ok: false, error: "invalid_quantity", productId: line.productId };
    }
    if (ids.has(line.productId)) return { ok: false, error: "duplicate_product", productId: line.productId };
    ids.add(line.productId);
  }

  return db.transaction(async (tx): Promise<ReceiveResult> => {
    // A fixed order, so two people receiving overlapping products can't wait on each other crosswise.
    const locked = await tx
      .select({ id: products.id, sku: products.sku, stock: products.stockQuantity, byWeight: products.soldByWeight })
      .from(products)
      .where(inArray(products.id, [...ids]))
      .orderBy(products.id)
      .for("update");
    const byId = new Map(locked.map((row) => [row.id, row]));

    const done: ReceivedLine[] = [];
    for (const line of lines) {
      const product = byId.get(line.productId);
      if (!product) return { ok: false, error: "not_found", productId: line.productId };
      if (!product.byWeight && !Number.isInteger(line.quantity)) return { ok: false, error: "whole_quantity_only", productId: line.productId };
      const after = roundQuantity(product.stock + line.quantity);
      if (after > MAX_STOCK) return { ok: false, error: "stock_too_large", productId: line.productId };
      done.push({ productId: product.id, sku: product.sku, before: product.stock, after, change: line.quantity });
    }

    for (const line of done) {
      await tx.update(products).set({ stockQuantity: line.after }).where(eq(products.id, line.productId));
    }
    await tx.insert(stockMovements).values(
      done.map((line) => ({
        productId: line.productId,
        quantityChange: line.change,
        quantityAfter: line.after,
        reason: "stock_in",
        note,
        createdBy: actorId,
      })),
    );
    return { ok: true, lines: done };
  });
}
