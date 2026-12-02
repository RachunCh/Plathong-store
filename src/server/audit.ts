import "server-only";

import { isIP } from "node:net";
import { headers } from "next/headers";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";

type AuditEvent = {
  action: string;
  entityType: string;
  entityId?: string;
  actorId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
};

async function getRequestContext() {
  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = forwarded || requestHeaders.get("x-real-ip") || "";
  return {
    ipAddress: isIP(candidate) ? candidate : null,
    userAgent: requestHeaders.get("user-agent")?.slice(0, 512) ?? null,
  };
}

// Audit logging must not break the action being audited, so failures are
// reported on the server only.
export async function writeAuditLog(event: AuditEvent) {
  try {
    const { ipAddress, userAgent } = await getRequestContext();
    await db.insert(auditLogs).values({
      actorId: event.actorId ?? null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      beforeData: event.beforeData,
      afterData: event.afterData,
      ipAddress,
      userAgent,
    });
  } catch (error) {
    console.error("Failed to write audit log", event.action, error);
  }
}
