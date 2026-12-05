"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { writeAuditLog } from "@/server/audit";
import { loadUserAccess } from "./access";
import { getSessionUser } from "./session";

export type LoginState = { message: string; email?: string };

// One message for every failure, so responses never reveal whether an
// account exists or why a sign-in was refused. English is always the second
// language.
const INVALID_MESSAGES = {
  th: "อีเมลหรือรหัสผ่านไม่ถูกต้อง (Incorrect email or password)",
  ja: "メールアドレスまたはパスワードが正しくありません (Incorrect email or password)",
} as const;

// The email is echoed back only so the form keeps what the user typed.
const invalidLogin = (email: string, lang: "th" | "ja"): LoginState => ({
  message: INVALID_MESSAGES[lang],
  email,
});

export async function login(
  _previousState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const lang = formData.get("lang") === "ja" ? "ja" : "th";

  if (!email || !password || email.length > 254 || password.length > 256) {
    return invalidLogin(email.slice(0, 254), lang);
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.user) {
    await writeAuditLog({
      action: "auth.login_failed",
      entityType: "auth",
      afterData: { email },
    });
    return invalidLogin(email, lang);
  }

  // A valid Supabase account is not enough: it needs an active staff profile.
  const access = await loadUserAccess(data.user.id);
  if (!access) {
    await supabase.auth.signOut();
    await writeAuditLog({
      action: "auth.login_denied",
      entityType: "auth",
      afterData: { email },
    });
    return invalidLogin(email, lang);
  }

  await writeAuditLog({
    actorId: access.id,
    action: "auth.login",
    entityType: "user",
    entityId: access.id,
  });

  redirect(access.mustChangePassword ? "/change-password" : "/dashboard");
}

export async function logout() {
  const user = await getSessionUser();
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();

  if (user) {
    await writeAuditLog({
      actorId: user.id,
      action: "auth.logout",
      entityType: "user",
      entityId: user.id,
    });
  }

  redirect("/login");
}
