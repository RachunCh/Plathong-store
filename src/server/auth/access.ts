import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { permissions, rolePermissions, roles, userProfiles } from "@/db/schema";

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
    permissions: new Set(grants.map((grant) => grant.code)),
  };
}
