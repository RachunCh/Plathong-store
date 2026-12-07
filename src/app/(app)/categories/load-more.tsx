"use server";

import { hasPermission, requireUser } from "@/server/auth/session";
import { CATEGORIES_PAGE_SIZE, listCategoriesPage } from "@/server/categories/service";
import { EMPTY_CHUNK, type RowChunk, cleanPage } from "@/server/row-chunk";
import { CategoryTableRow } from "./category-row";

// The next batch of rows for the category list (infinite scroll).
export async function loadMoreCategories(page: number): Promise<RowChunk> {
  const user = await requireUser();
  if (!hasPermission(user, "product.manage")) return EMPTY_CHUNK;

  const current = cleanPage(page);
  const { rows, total } = await listCategoriesPage(current);
  return {
    items: rows.map((category) => ({
      id: category.id,
      node: <CategoryTableRow key={category.id} category={category} lang={user.preferredLanguage} />,
    })),
    hasMore: current * CATEGORIES_PAGE_SIZE < total,
  };
}
