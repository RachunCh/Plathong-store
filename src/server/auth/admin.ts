import "server-only";

import { createClient } from "@supabase/supabase-js";

// Account changes go through the Supabase Auth admin API, which needs the secret
// key. This module is server-only and the only place that uses it for accounts.
function admin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are required for user management");
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export type AuthResult<T = object> =
  | ({ ok: true } & T)
  | { ok: false; error: "duplicate_email" | "account_failed" };

// An account with no password at all: nothing can be guessed or leaked. The user
// sets one through a one-time link.
export async function createAuthUser(email: string): Promise<AuthResult<{ id: string }>> {
  const { data, error } = await admin().auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (error || !data.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists") {
      return { ok: false, error: "duplicate_email" };
    }
    console.error("createUser failed", error?.code, error?.message);
    return { ok: false, error: "account_failed" };
  }
  return { ok: true, id: data.user.id };
}

export async function deleteAuthUser(id: string): Promise<void> {
  const { error } = await admin().auth.admin.deleteUser(id);
  if (error) console.error("deleteUser failed", error.code, error.message);
}

// A banned account can't sign in or refresh its session.
export async function setAuthBanned(id: string, banned: boolean): Promise<AuthResult> {
  const { error } = await admin().auth.admin.updateUserById(id, {
    ban_duration: banned ? "876000h" : "none",
  });
  if (error) {
    console.error("setBanned failed", error.code, error.message);
    return { ok: false, error: "account_failed" };
  }
  return { ok: true };
}

// A one-time token for setting a password. Supabase only creates the token here;
// the app emails it itself (see password-emails.ts), so no Supabase email
// template or Supabase SMTP is involved.
export async function createPasswordToken(email: string): Promise<AuthResult<{ token: string }>> {
  const { data, error } = await admin().auth.admin.generateLink({
    type: "recovery",
    email,
  });
  const token = data?.properties?.hashed_token;
  if (error || !token) {
    console.error("generateLink failed", error?.code, error?.message);
    return { ok: false, error: "account_failed" };
  }
  return { ok: true, token };
}
