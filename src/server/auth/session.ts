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
// then loads the active profile. Memoized per request.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Session checks use time-based values (token expiry), which Next.js does not
  // allow during prerendering; wait for a real request first.
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return loadUserAccess(data.user.id);
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/session-ended");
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
