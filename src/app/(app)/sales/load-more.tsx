"use server";

import { hasPermission, requireUser } from "@/server/auth/session";
import { PAGE_SIZE, listSales } from "@/server/sales/list";
import { type SaleListParams, parseSaleFilter } from "@/server/sales/list-filter";
import { EMPTY_CHUNK, type RowChunk, cleanPage } from "@/server/row-chunk";
import { SaleTableRow } from "./sale-row";

// The next batch of rows for the sales list (infinite scroll).
export async function loadMoreSales(params: Partial<SaleListParams>, page: number): Promise<RowChunk> {
  const user = await requireUser();
  if (!hasPermission(user, "sale.view")) return EMPTY_CHUNK;

  const current = cleanPage(page);
  const { rows, total } = await listSales(parseSaleFilter(params, current));
  const canShip = hasPermission(user, "sale.create");
  return {
    items: rows.map((row) => ({
      id: row.id,
      node: <SaleTableRow key={row.id} row={row} lang={user.preferredLanguage} canShip={canShip} />,
    })),
    hasMore: current * PAGE_SIZE < total,
  };
}
