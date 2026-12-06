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
import { createPasswordToken } from "./admin";
import { findActiveUserByEmail, loadUserAccess } from "./access";
import { sendMail } from "@/server/mail";
import { passwordLinkEmail, passwordLinkUrl } from "./password-emails";
import { clearRecovery, hasRecoveryCookie, markRecovery } from "./recovery";
import { resetRequestAllowed } from "./reset-throttle";
import { getCurrentUser } from "./session";

const field = (formData: FormData, name: string, max: number) =>
  String(formData.get(name) ?? "").slice(0, max);
const langOf = (formData: FormData) =>
  formData.get("lang") === "ja" ? "ja" : "th";

// Step 1: emails the user a one-time link to set a new password. The answer is
// the same whether or not the email has an account, so it can't be used to find
// out who has one; the email is only sent to an active staff account, and each
// account can only be asked for a few links per hour.
export async function requestPasswordReset(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const lang = langOf(formData);
  const email = field(formData, "email", 300).trim().toLowerCase();
  if (!z.email().max(254).safeParse(email).success) {
    return errorState(lang, "invalid_email", { email: text(lang, "invalid_email") }, { email });
  }

  const profile = await findActiveUserByEmail(email);
  if (profile && (await resetRequestAllowed(profile.id))) {
    // Recorded first, so failed attempts count towards the limit too.
    await writeAuditLog({
      actorId: profile.id,
      action: "auth.password_reset_requested",
      entityType: "user",
      entityId: profile.id,
    });
    try {
      const created = await createPasswordToken(email);
      if (created.ok) {
        const message = passwordLinkEmail({
          kind: "reset",
          lang: profile.preferredLanguage,
          name: profile.displayName,
          link: passwordLinkUrl(await siteUrl(), created.token),
        });
        await sendMail({ to: email, ...message });
      }
    } catch (error) {
      console.error("Sending the reset email failed", error);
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
  // Only the reason code is logged (never the token), so a failure can be told
  // apart on the server: expired, already used, or something else.
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) console.error("Reset link check failed", error.code, error.status);
    failed = Boolean(error);
  } else if (tokenHash && type === "recovery") {
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    if (error) console.error("Reset link check failed", error.code, error.status);
    failed = Boolean(error);
  } else {
    console.error("Reset link check failed: missing token");
  }

  // The reset only works for an active staff profile.
  if (!failed) {
    const { data } = await supabase.auth.getUser();
    if (!data.user || !(await loadUserAccess(data.user.id))) {
      console.error("Reset link refused: no active staff profile for this account");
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
  const user = await getCurrentUser();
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

  await writeAuditLog({
    actorId: user.id,
    action: "auth.password_reset",
    entityType: "user",
    entityId: user.id,
  });
  await supabase.auth.signOut({ scope: "global" });
  await clearRecovery();
  // Straight to the login page, with a notice that the password is set.
  redirect("/login?reset=1");
}

// Lets a signed-in user choose a new password. It asks for the current one first.
// Other devices are signed out; this one stays signed in.
export async function changePassword(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const lang = langOf(formData);
  const user = await getCurrentUser();
  if (!user) redirect("/session-ended");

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

  await writeAuditLog({
    actorId: user.id,
    action: "auth.password_change",
    entityType: "user",
    entityId: user.id,
  });
  await supabase.auth.signOut({ scope: "others" });
  redirect("/dashboard");
}
