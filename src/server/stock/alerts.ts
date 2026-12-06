import "server-only";

import { and, asc, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";

// A product needs refilling when it is sold (active) and its stock is at or below
// its alert level, or is empty. The same rule as the Low / Out tags in the list.
const needsRefill = and(
  eq(products.isActive, true),
  sql`(${products.stockQuantity} = 0 or ${products.stockQuantity} <= ${products.lowStockThreshold})`,
);

export type RefillSummary = { out: number; low: number };

export async function getRefillSummary(): Promise<RefillSummary> {
  const [row] = await db
    .select({
      out: count(sql`case when ${products.stockQuantity} = 0 then 1 end`),
      total: count(),
    })
    .from(products)
    .where(needsRefill);
  return { out: row.out, low: row.total - row.out };
}

// Only what the dashboard card shows.
export type RefillItem = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  stockQuantity: number;
  lowStockThreshold: number;
};

// Empty products first, then the ones furthest below their alert level.
export async function listRefillItems(limit: number): Promise<RefillItem[]> {
  return db
    .select({
      id: products.id,
      sku: products.sku,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      stockQuantity: products.stockQuantity,
      lowStockThreshold: products.lowStockThreshold,
    })
    .from(products)
    .where(needsRefill)
    .orderBy(
      sql`(${products.stockQuantity} = 0) desc`,
      sql`${products.stockQuantity}::float / greatest(${products.lowStockThreshold}, 1) asc`,
      asc(sql`lower(${products.sku})`),
    )
    .limit(limit);
}
