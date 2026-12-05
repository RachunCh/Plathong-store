"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { FormState } from "@/server/action-state";
import { errorState, successState } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { resetPasswordSchema } from "@/server/users/schema";
import { siteUrl } from "@/server/site-url";
import { clearMustChangePassword, findActiveUserIdByEmail, loadUserAccess } from "./access";
import { clearRecovery, hasRecoveryCookie, markRecovery } from "./recovery";
import { getSessionUser } from "./session";

const field = (formData: FormData, name: string, max: number) =>
  String(formData.get(name) ?? "").slice(0, max);
const langOf = (formData: FormData) =>
  formData.get("lang") === "ja" ? "ja" : "th";

// Step 1: asks Supabase to email a reset link. The answer is the same whether or
// not the email has an account, so it can't be used to find out who has one.
export async function requestPasswordReset(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const lang = langOf(formData);
  const email = field(formData, "email", 300).trim().toLowerCase();
  if (!z.email().max(254).safeParse(email).success) {
    return errorState(lang, "invalid_email", { email: text(lang, "invalid_email") }, { email });
  }

  const userId = await findActiveUserIdByEmail(email);
  if (userId) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${await siteUrl()}/reset-password/confirm`,
    });
    if (error) {
      if (error.status === 429) return errorState(lang, "reset_rate_limited", {}, { email });
      console.error("resetPasswordForEmail failed", error.code, error.message);
    } else {
      await writeAuditLog({
        actorId: userId,
        action: "auth.password_reset_requested",
        entityType: "user",
        entityId: userId,
      });
    }
  }
  return successState(lang, "reset_requested");
}

// Step 2: the emailed link opens a page with a button that calls this, so mail
// scanners that pre-open links can't use up the one-time token.
export async function confirmRecovery(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const lang = langOf(formData);
  const tokenHash = field(formData, "token_hash", 600);
  const type = field(formData, "type", 30);
  const code = field(formData, "code", 600);

  const supabase = await createSupabaseServerClient();
  let failed = true;
  if (code) {
    failed = Boolean((await supabase.auth.exchangeCodeForSession(code)).error);
  } else if (tokenHash && type === "recovery") {
    failed = Boolean(
      (await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash })).error,
    );
  }

  // The reset only works for an active staff profile.
  if (!failed) {
    const { data } = await supabase.auth.getUser();
    if (!data.user || !(await loadUserAccess(data.user.id))) {
      await supabase.auth.signOut();
      failed = true;
    }
  }
  if (failed) return errorState(lang, "reset_link_invalid");

  await markRecovery();
  redirect("/reset-password");
}

// Step 3: saves the new password, then signs the user out everywhere so they log
// in again with it. The password is never logged.
export async function updatePassword(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const lang = langOf(formData);
  const user = await getSessionUser();
  if (!user || !(await hasRecoveryCookie())) {
    return errorState(lang, "reset_link_invalid");
  }

  const parsed = resetPasswordSchema.safeParse({
    password: field(formData, "password", 200),
    confirm: field(formData, "confirm", 200),
  });
  if (!parsed.success) {
    return errorState(lang, "invalid_input", fieldErrorsFromIssues(parsed.error.issues, lang));
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") {
      return errorState(lang, "password_same", { password: text(lang, "password_same") });
    }
    if (error.code === "weak_password") {
      return errorState(lang, "password_too_short", { password: text(lang, "password_too_short") });
    }
    console.error("updateUser failed", error.code, error.message);
    return errorState(lang, "account_failed");
  }

  await clearMustChangePassword(user.id);
  await writeAuditLog({
    actorId: user.id,
    action: "auth.password_reset",
    entityType: "user",
    entityId: user.id,
  });
  await supabase.auth.signOut({ scope: "global" });
  await clearRecovery();
  return successState(lang, "password_changed");
}

// Lets a signed-in user choose a new password. It asks for the current one first.
// A user with a system-generated initial password has to do this before anything
// else. Other devices are signed out; this one stays signed in.
export async function changePassword(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const lang = langOf(formData);
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const current = field(formData, "current", 200);
  const parsed = resetPasswordSchema.safeParse({
    password: field(formData, "password", 200),
    confirm: field(formData, "confirm", 200),
  });
  const fieldErrors: Record<string, string> = {};
  if (!parsed.success) Object.assign(fieldErrors, fieldErrorsFromIssues(parsed.error.issues, lang));
  if (!current) fieldErrors.current = text(lang, "required");
  if (!parsed.success || !current) {
    return errorState(lang, "invalid_input", fieldErrors);
  }

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email;
  if (!email) redirect("/login");

  const check = await supabase.auth.signInWithPassword({ email, password: current });
  if (check.error) {
    return errorState(lang, "current_password_wrong", {
      current: text(lang, "current_password_wrong"),
    });
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") {
      return errorState(lang, "password_same", { password: text(lang, "password_same") });
    }
    if (error.code === "weak_password") {
      return errorState(lang, "password_too_short", { password: text(lang, "password_too_short") });
    }
    console.error("updateUser failed", error.code, error.message);
    return errorState(lang, "account_failed");
  }

  await clearMustChangePassword(user.id);
  await writeAuditLog({
    actorId: user.id,
    action: "auth.password_change",
    entityType: "user",
    entityId: user.id,
  });
  await supabase.auth.signOut({ scope: "others" });
  redirect("/dashboard");
}
