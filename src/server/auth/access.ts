import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { permissions, rolePermissions, roles, userProfiles } from "@/db/schema";
import { PERMISSIONS } from "@/db/seed/access-data";

export type CurrentUser = {
  id: string;
  displayName: string;
  preferredLanguage: "th" | "ja";
  role: { code: string; nameTh: string; nameJa: string };
  permissions: ReadonlySet<string>;
};

// Loads the profile and permissions for a Supabase auth user id. Returns null
// when the user has no profile or has been deactivated.
export async function loadUserAccess(
  userId: string,
): Promise<CurrentUser | null> {
  const [profile] = await db
    .select({
      id: userProfiles.id,
      displayName: userProfiles.displayName,
      preferredLanguage: userProfiles.preferredLanguage,
      isActive: userProfiles.isActive,
      roleId: roles.id,
      roleCode: roles.code,
      roleNameTh: roles.nameTh,
      roleNameJa: roles.nameJa,
    })
    .from(userProfiles)
    .innerJoin(roles, eq(roles.id, userProfiles.roleId))
    .where(eq(userProfiles.id, userId))
    .limit(1);

  if (!profile || !profile.isActive) return null;

  const grants = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(eq(rolePermissions.roleId, profile.roleId));

  return {
    id: profile.id,
    displayName: profile.displayName,
    preferredLanguage: profile.preferredLanguage === "ja" ? "ja" : "th",
    role: {
      code: profile.roleCode,
      nameTh: profile.roleNameTh,
      nameJa: profile.roleNameJa,
    },
    // The Owner is "everything": every permission the code defines, even one added by a feature
    // that has not been synced to the database yet (see `syncAccessAtStartup`).
    permissions: new Set([
      ...grants.map((grant) => grant.code),
      ...(profile.roleCode === "owner" ? PERMISSIONS.map((permission) => permission.code) : []),
    ]),
  };
}

// The active staff profile that signs in with this email, if any. Used so
// password emails are only sent to real, active accounts.
export async function findActiveUserByEmail(email: string): Promise<{
  id: string;
  displayName: string;
  preferredLanguage: "th" | "ja";
} | null> {
  const [row] = await db
    .select({
      id: userProfiles.id,
      displayName: userProfiles.displayName,
      preferredLanguage: userProfiles.preferredLanguage,
    })
    .from(userProfiles)
    .where(
      and(
        eq(userProfiles.isActive, true),
        sql`exists (select 1 from auth.users u where u.id = ${userProfiles.id} and lower(u.email) = ${email})`,
      ),
    )
    .limit(1);
  return row
    ? { ...row, preferredLanguage: row.preferredLanguage === "ja" ? "ja" : "th" }
    : null;
}
