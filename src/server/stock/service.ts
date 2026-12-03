import "server-only";

import { desc, eq, count } from "drizzle-orm";
import { db } from "@/db";
import { products, stockMovements, userProfiles } from "@/db/schema";
import { productImageUrl } from "@/server/storage";
import type { StockMode } from "./schema";

export const MOVEMENTS_PAGE_SIZE = 20;

// Only what the stock screen shows.
export type StockProduct = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  stockQuantity: number;
  lowStockThreshold: number;
  isActive: boolean;
  imageUrl: string | null;
};

export type MovementRow = {
  id: string;
  reason: string;
  quantityChange: number;
  quantityAfter: number;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
};

export async function getStockProduct(id: string): Promise<StockProduct | null> {
  const [row] = await db
    .select({
      id: products.id,
      sku: products.sku,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      stockQuantity: products.stockQuantity,
      lowStockThreshold: products.lowStockThreshold,
      isActive: products.isActive,
      imagePath: products.imagePath,
    })
    .from(products)
    .where(eq(products.id, id));
  if (!row) return null;
  const { imagePath, ...rest } = row;
  return { ...rest, imageUrl: productImageUrl(imagePath) };
}

export async function listMovements(productId: string, page: number) {
  const [{ total }] = await db
    .select({ total: count() })
    .from(stockMovements)
    .where(eq(stockMovements.productId, productId));

  const rows = await db
    .select({
      id: stockMovements.id,
      reason: stockMovements.reason,
      quantityChange: stockMovements.quantityChange,
      quantityAfter: stockMovements.quantityAfter,
      note: stockMovements.note,
      createdAt: stockMovements.createdAt,
      createdByName: userProfiles.displayName,
    })
    .from(stockMovements)
    .leftJoin(userProfiles, eq(userProfiles.id, stockMovements.createdBy))
    .where(eq(stockMovements.productId, productId))
    .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
    .limit(MOVEMENTS_PAGE_SIZE)
    .offset((page - 1) * MOVEMENTS_PAGE_SIZE);

  return {
    total,
    rows: rows.map(
      (row): MovementRow => ({ ...row, createdAt: row.createdAt.toISOString() }),
    ),
  };
}

export type RecordMovementResult =
  | {
      ok: true;
      sku: string;
      before: number;
      after: number;
      change: number;
    }
  | { ok: false; error: "not_found" | "same_quantity" | "stock_too_large" };

const MAX_STOCK = 100_000_000;

// The product row is locked, so the stock and its history change together and
// two people can't overwrite each other. Stock can never go below zero.
export async function recordStockMovement(args: {
  productId: string;
  mode: StockMode;
  quantity: number;
  note: string | null;
  actorId: string;
}): Promise<RecordMovementResult> {
  const { productId, mode, quantity, note, actorId } = args;

  return db.transaction(async (tx): Promise<RecordMovementResult> => {
    const [locked] = await tx
      .select({ sku: products.sku, stock: products.stockQuantity })
      .from(products)
      .where(eq(products.id, productId))
      .for("update");
    if (!locked) return { ok: false, error: "not_found" };

    const before = locked.stock;
    const after = mode === "stock_in" ? before + quantity : quantity;
    const change = after - before;
    if (change === 0) return { ok: false, error: "same_quantity" };
    if (after > MAX_STOCK) return { ok: false, error: "stock_too_large" };

    await tx
      .update(products)
      .set({ stockQuantity: after })
      .where(eq(products.id, productId));
    await tx.insert(stockMovements).values({
      productId,
      quantityChange: change,
      quantityAfter: after,
      reason: mode,
      note,
      createdBy: actorId,
    });

    return { ok: true, sku: locked.sku, before, after, change };
  });
}
