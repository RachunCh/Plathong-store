import "server-only";

import { asc, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, products } from "@/db/schema";
import { uniqueViolationName } from "@/server/db-errors";
import type { CategoryInput } from "@/server/products/schema";

// Only the fields the screen shows.
export type CategoryRow = {
  id: string;
  nameTh: string;
  nameJa: string;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
};

export type CategorySnapshot = Omit<CategoryRow, "productCount">;

export type SaveCategoryResult =
  | { ok: true; before: CategorySnapshot | null; after: CategorySnapshot }
  | { ok: false; error: "duplicate_name" | "not_found" };

const snapshotColumns = {
  id: categories.id,
  nameTh: categories.nameTh,
  nameJa: categories.nameJa,
  sortOrder: categories.sortOrder,
  isActive: categories.isActive,
};

// Every category, in the order set by dragging on the Categories screen.
export async function listCategories(): Promise<CategoryRow[]> {
  return db
    .select({ ...snapshotColumns, productCount: count(products.id) })
    .from(categories)
    .leftJoin(products, eq(products.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(asc(categories.sortOrder), asc(categories.nameTh), asc(categories.id));
}

export async function getCategory(
  id: string,
): Promise<(CategoryRow & { updatedAt: string }) | null> {
  const [row] = await db
    .select({
      ...snapshotColumns,
      productCount: sql<number>`(select count(*)::int from products p where p.category_id = categories.id)`,
      updatedAt: categories.updatedAt,
    })
    .from(categories)
    .where(eq(categories.id, id));
  return row ? { ...row, updatedAt: row.updatedAt.toISOString() } : null;
}

export async function createCategory(
  input: CategoryInput,
): Promise<SaveCategoryResult> {
  try {
    const [after] = await db
      .insert(categories)
      // A new category goes to the end of the list.
      .values({
        ...input,
        sortOrder: sql`(select coalesce(max(sort_order), 0) + 1 from categories)`,
      })
      .returning(snapshotColumns);
    return { ok: true, before: null, after };
  } catch (error) {
    if (uniqueViolationName(error) !== null) {
      return { ok: false, error: "duplicate_name" };
    }
    throw error;
  }
}

export async function updateCategory(
  id: string,
  input: CategoryInput,
): Promise<SaveCategoryResult> {
  try {
    return await db.transaction(async (tx): Promise<SaveCategoryResult> => {
      const [before] = await tx
        .select(snapshotColumns)
        .from(categories)
        .where(eq(categories.id, id))
        .for("update");
      if (!before) return { ok: false, error: "not_found" };

      const [after] = await tx
        .update(categories)
        .set(input)
        .where(eq(categories.id, id))
        .returning(snapshotColumns);
      return { ok: true, before, after };
    });
  } catch (error) {
    if (uniqueViolationName(error) !== null) {
      return { ok: false, error: "duplicate_name" };
    }
    throw error;
  }
}

export type ReorderResult =
  | { ok: true; before: string[]; after: string[] }
  | { ok: false; error: "not_found" };

// Saves the order of the list as dragged: the given categories first, in that order,
// then any that were added meanwhile, in their current order. Everything is renumbered
// 1, 2, 3, ... so equal numbers can never leave the order undecided.
export async function reorderCategories(orderedIds: string[]): Promise<ReorderResult> {
  return db.transaction(async (tx): Promise<ReorderResult> => {
    const current = await tx
      .select({ id: categories.id, sortOrder: categories.sortOrder })
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(categories.nameTh), asc(categories.id))
      .for("update");

    const known = new Set(current.map((row) => row.id));
    if (orderedIds.some((id) => !known.has(id))) return { ok: false, error: "not_found" };

    const given = new Set(orderedIds);
    const finalOrder = [...orderedIds, ...current.map((row) => row.id).filter((id) => !given.has(id))];
    const before = new Map(current.map((row) => [row.id, row.sortOrder]));

    for (const [index, id] of finalOrder.entries()) {
      if (before.get(id) !== index + 1) {
        await tx.update(categories).set({ sortOrder: index + 1 }).where(eq(categories.id, id));
      }
    }
    return { ok: true, before: current.map((row) => row.id), after: finalOrder };
  });
}
