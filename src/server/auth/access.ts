import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { permissions, rolePermissions, roles, userProfiles } from "@/db/schema";

export type CurrentUser = {
  id: string;
  displayName: string;
  preferredLanguage: "th" | "ja";
  role: { code: string; nameTh: string; nameJa: string };
  permissions: ReadonlySet<string>;
  // True until a user with a system-generated initial password sets their own.
  mustChangePassword: boolean;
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
      mustChangePassword: userProfiles.mustChangePassword,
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
    permissions: new Set(grants.map((grant) => grant.code)),
    mustChangePassword: profile.mustChangePassword,
  };
}

export async function clearMustChangePassword(userId: string): Promise<void> {
  await db
    .update(userProfiles)
    .set({ mustChangePassword: false })
    .where(eq(userProfiles.id, userId));
}

// Id of the active staff profile that signs in with this email, if any. Used so
// password-reset emails are only sent to real, active accounts.
export async function findActiveUserIdByEmail(
  email: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: userProfiles.id })
    .from(userProfiles)
    .where(
      and(
        eq(userProfiles.isActive, true),
        sql`exists (select 1 from auth.users u where u.id = ${userProfiles.id} and lower(u.email) = ${email})`,
      ),
    )
    .limit(1);
  return row?.id ?? null;
}
