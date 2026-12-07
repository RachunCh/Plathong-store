"use server";

import { z } from "zod";
import { hasPermission, requireUser } from "@/server/auth/session";
import { EMPTY_CHUNK, type RowChunk, cleanPage } from "@/server/row-chunk";
import { MOVEMENTS_PAGE_SIZE, listMovements } from "@/server/stock/service";
import { MovementTableRow } from "./movement-row";

// The next batch of rows for a product's stock history (infinite scroll).
export async function loadMoreMovements(productId: string, page: number): Promise<RowChunk> {
  const user = await requireUser();
  if (!hasPermission(user, "product.view") || !z.uuid().safeParse(productId).success) {
    return EMPTY_CHUNK;
  }

  const current = cleanPage(page);
  const { rows, total } = await listMovements(productId, current);
  return {
    items: rows.map((row) => ({
      id: row.id,
      node: <MovementTableRow key={row.id} row={row} lang={user.preferredLanguage} />,
    })),
    hasMore: current * MOVEMENTS_PAGE_SIZE < total,
  };
}
