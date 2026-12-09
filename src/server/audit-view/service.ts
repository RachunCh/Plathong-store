import "server-only";

import { and, asc, desc, eq, isNull, like, notInArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, userProfiles } from "@/db/schema";
import { AREAS, HIDDEN_ACTIONS, type AuditFilter } from "./filter";

export const AUDIT_PAGE_SIZE = 30;

export type AuditRow = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  beforeData: unknown;
  afterData: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  actorId: string | null;
  actorName: string | null;
};

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

// One page of the log, newest first. It asks for one row more than a page to know
// whether there is another page (counting a log this long on every scroll is wasteful).
export async function listAuditLog(filter: AuditFilter) {
  const conditions: SQL[] = [notInArray(auditLogs.action, HIDDEN_ACTIONS)];
  if (filter.area) conditions.push(like(auditLogs.action, `${AREAS[filter.area]}%`));
  if (filter.actor === "none") conditions.push(isNull(auditLogs.actorId));
  else if (filter.actor) conditions.push(eq(auditLogs.actorId, filter.actor));
  if (filter.from) {
    conditions.push(sql`${auditLogs.createdAt} >= (${filter.from}::date)::timestamp at time zone 'Asia/Tokyo'`);
  }
  if (filter.to) {
    conditions.push(sql`${auditLogs.createdAt} < ((${filter.to}::date + 1)::timestamp at time zone 'Asia/Tokyo')`);
  }
  if (filter.q) {
    const pattern = `%${escapeLike(filter.q)}%`;
    conditions.push(
      sql`concat_ws(' ', ${auditLogs.action}, ${auditLogs.entityId}, ${auditLogs.beforeData}::text, ${auditLogs.afterData}::text, ${userProfiles.displayName}) ilike ${pattern}`,
    );
  }

  const rows = await db
    .select({
      id: auditLogs.id,
      createdAt: auditLogs.createdAt,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      beforeData: auditLogs.beforeData,
      afterData: auditLogs.afterData,
      ipAddress: auditLogs.ipAddress,
      userAgent: auditLogs.userAgent,
      actorId: auditLogs.actorId,
      actorName: userProfiles.displayName,
    })
    .from(auditLogs)
    .leftJoin(userProfiles, eq(userProfiles.id, auditLogs.actorId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(AUDIT_PAGE_SIZE + 1)
    .offset((filter.page - 1) * AUDIT_PAGE_SIZE);

  return {
    hasMore: rows.length > AUDIT_PAGE_SIZE,
    rows: rows.slice(0, AUDIT_PAGE_SIZE).map((row): AuditRow => ({ ...row, createdAt: row.createdAt.toISOString() })),
  };
}

// For the "who" filter: everyone with an account, active first.
export async function listActorOptions() {
  return db
    .select({ id: userProfiles.id, name: userProfiles.displayName })
    .from(userProfiles)
    .orderBy(desc(userProfiles.isActive), asc(sql`lower(${userProfiles.displayName})`));
}
