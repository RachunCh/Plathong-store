import { notInArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { permissions, rolePermissions, roles } from "../schema";
import { PERMISSIONS, ROLES } from "./access-data";

// Works with the app's connection and with the seed script's own (no app imports on purpose).
export type AccessDb = PostgresJsDatabase<Record<string, unknown>>;

// Makes the database match what the code defines, so a new feature's permission needs no
// manual step:
//  - every permission in `PERMISSIONS` exists (names kept up to date), removed ones are deleted;
//  - the built-in roles exist;
//  - a permission that is NEW to this database is given to the roles that have it by default
//    (`ROLES`), once: what an Owner changes later on the Roles screen is never reset;
//  - the Owner always holds every permission.
// Safe to run any number of times, and by two servers at once.
export async function syncAccessData(tx: AccessDb): Promise<{ added: string[] }> {
  const knownRows = await tx.select({ code: permissions.code }).from(permissions);
  const knownCodes = new Set(knownRows.map((row) => row.code));
  const added = PERMISSIONS.map((permission) => permission.code).filter((code) => !knownCodes.has(code));
  const newCodes = new Set(added);

  await tx
    .insert(permissions)
    .values(PERMISSIONS.map(({ code, module, nameTh, nameJa }) => ({ code, module, nameTh, nameJa })))
    .onConflictDoUpdate({
      target: permissions.code,
      set: { module: sql`excluded.module`, nameTh: sql`excluded.name_th`, nameJa: sql`excluded.name_ja` },
    });

  // Permissions that are no longer defined are removed; their role grants go with them (cascade).
  await tx.delete(permissions).where(
    notInArray(permissions.code, PERMISSIONS.map((permission) => permission.code)),
  );

  const permissionRows = await tx.select({ id: permissions.id, code: permissions.code }).from(permissions);
  const permissionIdByCode = new Map(permissionRows.map((row) => [row.code, row.id]));

  for (const role of ROLES) {
    const [roleRow] = await tx
      .insert(roles)
      .values({ code: role.code, nameTh: role.nameTh, nameJa: role.nameJa, description: role.description, isSystem: true })
      .onConflictDoUpdate({
        target: roles.code,
        set: { nameTh: role.nameTh, nameJa: role.nameJa, description: role.description, isSystem: true },
      })
      .returning({ id: roles.id });

    const wanted = role.code === "owner" ? PERMISSIONS.map((permission) => permission.code) : role.permissions.filter((code) => newCodes.has(code));
    const grants = wanted.map((code) => {
      const permissionId = permissionIdByCode.get(code);
      if (!permissionId) throw new Error(`Unknown permission: ${code}`);
      return { roleId: roleRow.id, permissionId };
    });
    if (grants.length > 0) await tx.insert(rolePermissions).values(grants).onConflictDoNothing();
  }
  return { added };
}

// A cheap look (two small queries) at whether a sync is needed, so starting the app costs next to nothing.
export async function accessNeedsSync(db: AccessDb): Promise<boolean> {
  const rows = await db.select({ code: permissions.code }).from(permissions);
  if (rows.length !== PERMISSIONS.length) return true;
  const have = new Set(rows.map((row) => row.code));
  if (PERMISSIONS.some((permission) => !have.has(permission.code))) return true;
  const [owner] = await db.select({ n: sql<number>`count(*)::int` }).from(rolePermissions)
    .innerJoin(roles, sql`${roles.id} = ${rolePermissions.roleId}`)
    .where(sql`${roles.code} = 'owner'`);
  return Number(owner?.n ?? 0) < PERMISSIONS.length;
}
