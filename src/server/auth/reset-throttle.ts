import "server-only";

import { and, count, eq, gt, max, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";

const MAX_PER_HOUR = 5;
const MIN_GAP_MS = 60_000;

// Limits password emails per account (at most 5 an hour, 1 a minute), so the
// form can't be used to flood someone's inbox. Counted from the audit log.
export async function resetRequestAllowed(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ total: count(), last: max(auditLogs.createdAt) })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.action, "auth.password_reset_requested"),
        eq(auditLogs.entityId, userId),
        gt(auditLogs.createdAt, sql`now() - interval '1 hour'`),
      ),
    );
  if (row.total >= MAX_PER_HOUR) return false;
  return !row.last || Date.now() - row.last.getTime() >= MIN_GAP_MS;
}
