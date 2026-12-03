import "server-only";

import type { PermissionCode } from "@/db/seed/access-data";
import type { Lang } from "@/lib/language";
import type { FormState } from "./action-state";
import { type MessageCode, text } from "./messages";
import { type CurrentUser, hasPermission, requireUser } from "./auth/session";

export function errorState(
  lang: Lang,
  code: MessageCode,
  fieldErrors: Record<string, string> = {},
  values: Record<string, string> = {},
): FormState {
  return { status: "error", message: text(lang, code), fieldErrors, values };
}

export function successState(lang: Lang, code: MessageCode): FormState {
  return {
    status: "success",
    message: text(lang, code),
    fieldErrors: {},
    values: {},
  };
}

type Guarded =
  | { user: CurrentUser; denied: null }
  | { user: null; denied: FormState };

// Every Server Action starts here: it checks the session and the permission on
// the server. A signed-out visitor is redirected to the login page.
export async function guard(permission: PermissionCode): Promise<Guarded> {
  const user = await requireUser();
  if (!hasPermission(user, permission)) {
    return {
      user: null,
      denied: errorState(user.preferredLanguage, "no_permission"),
    };
  }
  return { user, denied: null };
}
