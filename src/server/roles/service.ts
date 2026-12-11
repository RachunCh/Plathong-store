import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { permissions, rolePermissions, roles } from "@/db/schema";
import { OWNER_ONLY_PERMISSIONS, PERMISSIONS } from "@/db/seed/access-data";

// What the Roles screen shows: every role, every permission the code defines (so a new
// feature's permission appears by itself), and who has what.
export type RoleMatrix = {
  roles: { id: string; code: string; nameTh: string; nameJa: string; isOwner: boolean }[];
  permissions: {
    code: string;
    module: string;
    nameTh: string;
    nameJa: string;
    nameEn: string;
    planned: boolean;
    ownerOnly: boolean;
  }[];
  granted: Record<string, string[]>;
};

export async function loadRoleMatrix(): Promise<RoleMatrix> {
  const [roleRows, inDb, grants] = await Promise.all([
    db.select({ id: roles.id, code: roles.code, nameTh: roles.nameTh, nameJa: roles.nameJa }).from(roles).orderBy(asc(roles.createdAt)),
    db.select({ code: permissions.code }).from(permissions),
    db
      .select({ roleCode: roles.code, code: permissions.code })
      .from(rolePermissions)
      .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId)),
  ]);
  const present = new Set(inDb.map((row) => row.code));
  const granted: Record<string, string[]> = {};
  for (const row of grants) (granted[row.roleCode] ??= []).push(row.code);

  // Owner first, then the others in the order they were made.
  const ordered = [...roleRows].sort((a, b) => Number(b.code === "owner") - Number(a.code === "owner"));
  return {
    roles: ordered.map((role) => ({ ...role, isOwner: role.code === "owner" })),
    permissions: PERMISSIONS.filter((permission) => present.has(permission.code)).map((permission) => ({
      code: permission.code,
      module: permission.module,
      nameTh: permission.nameTh,
      nameJa: permission.nameJa,
      nameEn: permission.nameEn,
      planned: "planned" in permission && permission.planned === true,
      ownerOnly: OWNER_ONLY_PERMISSIONS.includes(permission.code),
    })),
    granted,
  };
}

export type RoleChange = { roleId: string; roleCode: string; granted: string[]; revoked: string[] };

// Sets what each role may do. `wanted` maps a role code to the permission codes it should have.
// The Owner is never changed (always everything), unknown permission codes are ignored, and
// Owner-only permissions are never given to anyone else. Returns what actually changed.
export async function saveRolePermissions(wanted: Record<string, string[]>): Promise<RoleChange[]> {
  return db.transaction(async (tx) => {
    const roleRows = await tx
      .select({ id: roles.id, code: roles.code })
      .from(roles)
      .where(inArray(roles.code, Object.keys(wanted)))
      .orderBy(asc(roles.id))
      .for("update");
    const permissionRows = await tx.select({ id: permissions.id, code: permissions.code }).from(permissions);
    const idByCode = new Map(permissionRows.map((row) => [row.code, row.id]));

    const changes: RoleChange[] = [];
    for (const role of roleRows) {
      if (role.code === "owner") continue;
      const desired = new Set(
        (wanted[role.code] ?? []).filter((code) => idByCode.has(code) && !OWNER_ONLY_PERMISSIONS.includes(code)),
      );
      const current = await tx
        .select({ code: permissions.code })
        .from(rolePermissions)
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(eq(rolePermissions.roleId, role.id));
      const have = new Set(current.map((row) => row.code));
      // A permission still in the database but no longer defined in code can't be offered on the screen; leave it.
      const defined = new Set<string>(PERMISSIONS.map((permission) => permission.code));

      const granted = [...desired].filter((code) => !have.has(code));
      const revoked = [...have].filter((code) => defined.has(code) && !desired.has(code));
      if (granted.length > 0) {
        await tx.insert(rolePermissions).values(granted.map((code) => ({ roleId: role.id, permissionId: idByCode.get(code)! }))).onConflictDoNothing();
      }
      if (revoked.length > 0) {
        await tx.delete(rolePermissions).where(and(eq(rolePermissions.roleId, role.id), inArray(rolePermissions.permissionId, revoked.map((code) => idByCode.get(code)!))));
      }
      if (granted.length > 0 || revoked.length > 0) {
        changes.push({ roleId: role.id, roleCode: role.code, granted: granted.sort(), revoked: revoked.sort() });
      }
    }
    return changes;
  });
}
