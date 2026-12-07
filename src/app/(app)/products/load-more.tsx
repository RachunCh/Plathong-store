"use server";

import { hasPermission, requireUser } from "@/server/auth/session";
import { parseProductFilter, type ProductListParams } from "@/server/products/filter";
import { PAGE_SIZE, listProducts } from "@/server/products/service";
import { EMPTY_CHUNK, type RowChunk, cleanPage } from "@/server/row-chunk";
import { ProductTableRow } from "./product-row";

// The next batch of rows for the product list (infinite scroll).
export async function loadMoreProducts(
  params: Partial<ProductListParams>,
  page: number,
): Promise<RowChunk> {
  const user = await requireUser();
  if (!hasPermission(user, "product.view")) return EMPTY_CHUNK;

  const current = cleanPage(page);
  const { rows, total } = await listProducts(parseProductFilter(params, current));
  const canEdit = hasPermission(user, "product.manage");
  return {
    items: rows.map((row) => ({
      id: row.id,
      node: <ProductTableRow key={row.id} row={row} lang={user.preferredLanguage} canEdit={canEdit} />,
    })),
    hasMore: current * PAGE_SIZE < total,
  };
}
