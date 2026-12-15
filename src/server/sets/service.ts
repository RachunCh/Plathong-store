import "server-only";

import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { productSetItems, productSets, products } from "@/db/schema";
import { uniqueViolationName } from "@/server/db-errors";
import { normalizeQuery } from "@/server/products/search";
import type { SetInput } from "./schema";

// What the Sets list shows: only these fields leave the server.
export type SetRow = {
  id: string;
  nameTh: string;
  nameJa: string;
  isActive: boolean;
  itemCount: number;
  // What one set costs the customer, and what the same products cost bought one by one.
  setTotal: number;
  regularTotal: number;
};

export async function listSets(): Promise<SetRow[]> {
  const rows = await db
    .select({
      id: productSets.id,
      nameTh: productSets.nameTh,
      nameJa: productSets.nameJa,
      isActive: productSets.isActive,
      itemCount: sql<number>`count(${productSetItems.productId})::int`,
      setTotal: sql<number>`coalesce(sum(${productSetItems.quantity} * ${productSetItems.price}), 0)::int`,
      regularTotal: sql<number>`coalesce(sum(${productSetItems.quantity} * ${products.standardPrice}), 0)::int`,
    })
    .from(productSets)
    .leftJoin(productSetItems, eq(productSetItems.setId, productSets.id))
    .leftJoin(products, eq(products.id, productSetItems.productId))
    .groupBy(productSets.id)
    .orderBy(asc(sql`lower(${productSets.nameTh})`), asc(productSets.id));
  return rows;
}

export type SetDetail = {
  id: string;
  nameTh: string;
  nameJa: string;
  isActive: boolean;
  updatedAt: string;
  items: {
    productId: string;
    sku: string;
    nameTh: string;
    nameJa: string;
    stock: number;
    standardPrice: number;
    isActive: boolean;
    quantity: number;
    price: number;
  }[];
};

export async function getSet(id: string): Promise<SetDetail | null> {
  const [set] = await db.select().from(productSets).where(eq(productSets.id, id));
  if (!set) return null;
  const items = await db
    .select({
      productId: products.id,
      sku: products.sku,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      stock: products.stockQuantity,
      standardPrice: products.standardPrice,
      isActive: products.isActive,
      quantity: productSetItems.quantity,
      price: productSetItems.price,
    })
    .from(productSetItems)
    .innerJoin(products, eq(products.id, productSetItems.productId))
    .where(eq(productSetItems.setId, id))
    .orderBy(asc(productSetItems.position));
  return { id: set.id, nameTh: set.nameTh, nameJa: set.nameJa, isActive: set.isActive, updatedAt: set.updatedAt.toISOString(), items };
}

// For the audit log: no prices of cost, just what the set holds, "SKU:quantity@price".
export type SetSnapshot = { id: string; nameTh: string; nameJa: string; isActive: boolean; items: string };

export type SaveSetResult =
  | { ok: true; before: SetSnapshot | null; after: SetSnapshot }
  | { ok: false; error: "duplicate_name" | "not_found" | "set_product_invalid"; productId?: string };

async function snapshotOf(tx: Pick<typeof db, "select">, id: string): Promise<SetSnapshot | null> {
  const [set] = await tx.select().from(productSets).where(eq(productSets.id, id));
  if (!set) return null;
  const items = await tx
    .select({ sku: products.sku, quantity: productSetItems.quantity, price: productSetItems.price })
    .from(productSetItems)
    .innerJoin(products, eq(products.id, productSetItems.productId))
    .where(eq(productSetItems.setId, id))
    .orderBy(asc(productSetItems.position));
  return {
    id: set.id,
    nameTh: set.nameTh,
    nameJa: set.nameJa,
    isActive: set.isActive,
    items: items.map((entry) => `${entry.sku}:${entry.quantity}@${entry.price}`).join(","),
  };
}

// Creates a set, or replaces an existing one (its name, on/off and every product in it) in one transaction.
export async function saveSet(id: string | null, input: SetInput): Promise<SaveSetResult> {
  try {
    return await db.transaction(async (tx): Promise<SaveSetResult> => {
      let before: SetSnapshot | null = null;
      if (id) {
        const [locked] = await tx.select({ id: productSets.id }).from(productSets).where(eq(productSets.id, id)).for("update");
        if (!locked) return { ok: false, error: "not_found" };
        before = await snapshotOf(tx, id);
      }

      // Only products that can be sold by the piece: switched on, and not sold by weight.
      const found = await tx
        .select({ id: products.id, isActive: products.isActive, soldByWeight: products.soldByWeight })
        .from(products)
        .where(inArray(products.id, input.items.map((entry) => entry.productId)));
      const byId = new Map(found.map((product) => [product.id, product]));
      for (const entry of input.items) {
        const product = byId.get(entry.productId);
        if (!product || !product.isActive || product.soldByWeight) return { ok: false, error: "set_product_invalid", productId: entry.productId };
      }

      let setId = id;
      if (setId) {
        await tx.update(productSets).set({ nameTh: input.nameTh, nameJa: input.nameJa, isActive: input.isActive }).where(eq(productSets.id, setId));
        await tx.delete(productSetItems).where(eq(productSetItems.setId, setId));
      } else {
        const [created] = await tx
          .insert(productSets)
          .values({ nameTh: input.nameTh, nameJa: input.nameJa, isActive: input.isActive })
          .returning({ id: productSets.id });
        setId = created.id;
      }
      await tx.insert(productSetItems).values(
        input.items.map((entry, index) => ({ setId: setId!, productId: entry.productId, quantity: entry.quantity, price: entry.price, position: index + 1 })),
      );
      const after = (await snapshotOf(tx, setId))!;
      return { ok: true, before, after };
    });
  } catch (error) {
    if (uniqueViolationName(error) !== null) return { ok: false, error: "duplicate_name" };
    throw error;
  }
}

const fold = (column: unknown) => sql`replace(lower(normalize(${column}, NFKC)), ' ', '')`;
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

// One set in the register's search popup.
export type SetSuggestion = {
  kind: "set";
  id: string;
  nameTh: string;
  nameJa: string;
  // What one set costs, and how many sets the stock allows right now.
  price: number;
  available: number;
  items: { sku: string; nameTh: string; nameJa: string; quantity: number; price: number }[];
};

// The word "set" in the languages staff type it in (Thai has two spellings of the last letter, with or
// without the tone mark). Typing it (or the first 3 letters of it) lists every set.
const SET_WORDS = ["set", "เซ็ต", "เซ็ท", "เซต", "เซท", "セット"];
const LIST_ALL_LIMIT = 50;
const NAME_MATCH_LIMIT = 4;
export const asksForAllSets = (normalizedQuery: string) =>
  SET_WORDS.some((word) => normalizedQuery === word || (normalizedQuery.length >= 3 && word.startsWith(normalizedQuery)));

// Live suggestions for the register: the switched-on sets whose name matches what was typed, or all of
// them when the word "set" is typed.
export async function suggestSets(query: string): Promise<SetSuggestion[]> {
  const normalized = normalizeQuery(query);
  if (!normalized) return [];
  const pattern = `%${escapeLike(normalized)}%`;
  const all = asksForAllSets(normalized);
  const matches = await db
    .select({ id: productSets.id, nameTh: productSets.nameTh, nameJa: productSets.nameJa })
    .from(productSets)
    .where(
      all
        ? eq(productSets.isActive, true)
        : sql`${productSets.isActive} and (${fold(productSets.nameTh)} like ${pattern} or ${fold(productSets.nameJa)} like ${pattern})`,
    )
    .orderBy(asc(sql`lower(${productSets.nameTh})`))
    .limit(all ? LIST_ALL_LIMIT : NAME_MATCH_LIMIT);
  if (matches.length === 0) return [];

  const rows = await db
    .select({
      setId: productSetItems.setId,
      sku: products.sku,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      stock: products.stockQuantity,
      isActive: products.isActive,
      soldByWeight: products.soldByWeight,
      quantity: productSetItems.quantity,
      price: productSetItems.price,
    })
    .from(productSetItems)
    .innerJoin(products, eq(products.id, productSetItems.productId))
    .where(inArray(productSetItems.setId, matches.map((match) => match.id)))
    .orderBy(asc(productSetItems.position));

  return matches.map((match) => {
    const own = rows.filter((row) => row.setId === match.id);
    // A set with a product that is off (or now sold by weight) can't be sold: nothing is available.
    const sellable = own.length > 0 && own.every((row) => row.isActive && !row.soldByWeight);
    const available = sellable ? Math.min(...own.map((row) => Math.floor(row.stock / row.quantity))) : 0;
    return {
      kind: "set" as const,
      id: match.id,
      nameTh: match.nameTh,
      nameJa: match.nameJa,
      price: own.reduce((sum, row) => sum + row.quantity * row.price, 0),
      available,
      items: own.map(({ sku, nameTh, nameJa, quantity, price }) => ({ sku, nameTh, nameJa, quantity, price })),
    };
  });
}
