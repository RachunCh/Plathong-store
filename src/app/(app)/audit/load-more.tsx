"use server";

import { hasPermission, requireUser } from "@/server/auth/session";
import { type AuditListParams, parseAuditFilter } from "@/server/audit-view/filter";
import { listAuditLog } from "@/server/audit-view/service";
import { EMPTY_CHUNK, type RowChunk, cleanPage } from "@/server/row-chunk";
import { AuditTableRow } from "./audit-row";

// The next batch of rows for the audit log (infinite scroll).
export async function loadMoreAudit(params: Partial<AuditListParams>, page: number): Promise<RowChunk> {
  const user = await requireUser();
  if (!hasPermission(user, "audit.view")) return EMPTY_CHUNK;

  const { rows, hasMore } = await listAuditLog(parseAuditFilter(params, cleanPage(page)));
  const canViewCost = hasPermission(user, "product.cost.view");
  return {
    items: rows.map((row) => ({
      id: row.id,
      node: <AuditTableRow key={row.id} row={row} lang={user.preferredLanguage} canViewCost={canViewCost} />,
    })),
    hasMore,
  };
}
