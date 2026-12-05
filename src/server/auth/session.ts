import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import type { PermissionCode } from "@/db/seed/access-data";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type CurrentUser, loadUserAccess } from "./access";

export type { CurrentUser };

export class ForbiddenError extends Error {
  constructor() {
    super("Forbidden");
  }
}

// Verifies the session with the Supabase Auth server (not just the cookie),
// then loads the active profile. Memoized per request. This includes users who
// still have to choose their own password; only the change-password page and
// the sign-out use it directly.
export const getSessionUser = cache(async (): Promise<CurrentUser | null> => {
  // Session checks use time-based values (token expiry), which Next.js does not
  // allow during prerendering; wait for a real request first.
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return loadUserAccess(data.user.id);
});

// The signed-in user, or null. A user who must still choose their own password
// counts as not signed in here, so no data or action is available to them.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const user = await getSessionUser();
  return user && !user.mustChangePassword ? user : null;
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return user;
}

export function hasPermission(user: CurrentUser, code: PermissionCode) {
  return user.permissions.has(code);
}

// Use at the start of every Server Action and Route Handler that needs a
// permission; the UI hiding a button is not an access check.
export async function requirePermission(
  code: PermissionCode,
): Promise<CurrentUser> {
  const user = await requireUser();
  if (!hasPermission(user, code)) throw new ForbiddenError();
  return user;
}
