import "server-only";

import { asc, inArray } from "drizzle-orm";
import { productSetItems, productSets } from "@/db/schema";
import { MAX_QUANTITY } from "./calc";
import type { Executor } from "./cart";

// What the register sends for a set: which set and how many of it (a whole number). Never a price.
export type SetRequest = { setId: string; quantity: number };

export type MergedSet = { setId: string; count: number; valid: boolean };

// The same set twice is one entry with the counts added; a count that is not a whole number from 1 up
// to the largest quantity is marked not valid (checked per request, so a bad one can't be hidden by adding).
export function mergeSets(requests: readonly SetRequest[]): MergedSet[] {
  const merged = new Map<string, MergedSet>();
  for (const request of requests) {
    const valid = Number.isInteger(request.quantity) && request.quantity >= 1 && request.quantity <= MAX_QUANTITY;
    const existing = merged.get(request.setId);
    if (existing) {
      existing.count += valid ? request.quantity : 0;
      existing.valid = existing.valid && valid;
    } else {
      merged.set(request.setId, { setId: request.setId, count: valid ? request.quantity : 0, valid });
    }
  }
  return [...merged.values()];
}

export type SaleSet = {
  id: string;
  nameTh: string;
  nameJa: string;
  isActive: boolean;
  items: { productId: string; quantity: number; price: number }[];
};

export async function loadSets(executor: Executor, ids: string[]): Promise<Map<string, SaleSet>> {
  if (ids.length === 0) return new Map();
  const sets = await executor
    .select({ id: productSets.id, nameTh: productSets.nameTh, nameJa: productSets.nameJa, isActive: productSets.isActive })
    .from(productSets)
    .where(inArray(productSets.id, ids));
  const items = await executor
    .select({ setId: productSetItems.setId, productId: productSetItems.productId, quantity: productSetItems.quantity, price: productSetItems.price })
    .from(productSetItems)
    .where(inArray(productSetItems.setId, ids))
    .orderBy(asc(productSetItems.position));
  return new Map(
    sets.map((set) => [
      set.id,
      { ...set, items: items.filter((item) => item.setId === set.id).map(({ productId, quantity, price }) => ({ productId, quantity, price })) },
    ]),
  );
}
