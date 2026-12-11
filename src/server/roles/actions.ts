"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/server/action-state";
import { guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { saveRolePermissions } from "./service";

// Saves the checkboxes of the Roles screen: fields named `grant:<role code>:<permission code>`.
// Owner only (`role.manage`). Takes effect at once, because permissions are read on every page.
export async function saveRoles(_previousState: FormState, formData: FormData): Promise<FormState> {
  const { user, denied } = await guard("role.manage");
  if (denied) return denied;

  const wanted: Record<string, string[]> = {};
  for (const [key, value] of formData.entries()) {
    const match = /^grant:([a-z0-9_]{1,40}):([a-z0-9_.]{1,60})$/.exec(key);
    if (!match || value !== "on") continue;
    (wanted[match[1]] ??= []).push(match[2]);
  }
  // A role whose boxes are all empty sends nothing, so the roles the form showed are listed too.
  for (const role of String(formData.get("roles") ?? "").split(",")) {
    if (/^[a-z0-9_]{1,40}$/.test(role)) wanted[role] ??= [];
  }

  const changes = await saveRolePermissions(wanted);
  for (const change of changes) {
    await writeAuditLog({
      actorId: user.id,
      action: "role.permissions_update",
      entityType: "role",
      entityId: change.roleId,
      beforeData: { role: change.roleCode },
      afterData: {
        role: change.roleCode,
        granted: change.granted.join(", ") || null,
        revoked: change.revoked.join(", ") || null,
      },
    });
  }

  revalidatePath("/roles");
  redirect(`/roles?saved=${changes.length > 0 ? "updated" : "unchanged"}`);
}
