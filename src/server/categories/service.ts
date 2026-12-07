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

export const CATEGORIES_PAGE_SIZE = 25;

const categoryRowsQuery = () =>
  db
    .select({ ...snapshotColumns, productCount: count(products.id) })
    .from(categories)
    .leftJoin(products, eq(products.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(asc(categories.sortOrder), asc(categories.nameTh), asc(categories.id));

// Every category (for dropdowns).
export async function listCategories(): Promise<CategoryRow[]> {
  return categoryRowsQuery();
}

// One page of the category list screen (infinite scroll).
export async function listCategoriesPage(page: number) {
  const [{ total }] = await db.select({ total: count() }).from(categories);
  const rows: CategoryRow[] = await categoryRowsQuery()
    .limit(CATEGORIES_PAGE_SIZE)
    .offset((page - 1) * CATEGORIES_PAGE_SIZE);
  return { total, rows };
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
      .values(input)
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
