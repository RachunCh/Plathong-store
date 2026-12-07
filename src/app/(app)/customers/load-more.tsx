"use server";

import { hasPermission, requireUser } from "@/server/auth/session";
import { type CustomerListParams, parseCustomerFilter } from "@/server/customers/filter";
import { PAGE_SIZE, listCustomers } from "@/server/customers/service";
import { EMPTY_CHUNK, type RowChunk, cleanPage } from "@/server/row-chunk";
import { CustomerTableRow } from "./customer-row";

// The next batch of rows for the customer list (infinite scroll).
export async function loadMoreCustomers(
  params: Partial<CustomerListParams>,
  page: number,
): Promise<RowChunk> {
  const user = await requireUser();
  if (!hasPermission(user, "customer.view")) return EMPTY_CHUNK;

  const current = cleanPage(page);
  const { rows, total } = await listCustomers(parseCustomerFilter(params, current));
  const canEdit = hasPermission(user, "customer.manage");
  return {
    items: rows.map((row) => ({
      id: row.id,
      node: <CustomerTableRow key={row.id} row={row} lang={user.preferredLanguage} canEdit={canEdit} />,
    })),
    hasMore: current * PAGE_SIZE < total,
  };
}
