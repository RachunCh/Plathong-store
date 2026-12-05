"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { sendMail } from "@/server/mail";
import { siteUrl } from "@/server/site-url";
import { passwordLinkEmail, passwordLinkUrl } from "@/server/auth/password-emails";
import { createUserSchema, updateSelfSchema, updateUserSchema } from "./schema";
import { createUser, updateUser, userAuditView } from "./service";

const field = (formData: FormData, name: string, max: number) =>
  String(formData.get(name) ?? "").slice(0, max);

const errorField: Record<string, string> = {
  duplicate_email: "email",
  invalid_role: "roleId",
  cannot_manage_user: "roleId",
};

// Creates a user, or updates one when the form includes its id. A new user gets an
// email with a one-time link to set their own password; nobody else sets or sees a
// password.
export async function saveUser(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("user.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;
  const actor = { id: user.id, roleCode: user.role.code };

  const idValue = formData.get("id");
  const id = typeof idValue === "string" && idValue ? idValue : null;
  if (id && !z.uuid().safeParse(id).success) {
    return errorState(lang, "not_found");
  }

  const submitted: Record<string, string> = {
    email: field(formData, "email", 300),
    displayName: field(formData, "displayName", 300),
    roleId: field(formData, "roleId", 60),
    preferredLanguage: field(formData, "preferredLanguage", 10),
    isActive: formData.get("isActive") === "on" ? "on" : "off",
  };

  if (!id) {
    const parsed = createUserSchema.safeParse(submitted);
    if (!parsed.success) {
      return errorState(
        lang,
        "invalid_input",
        fieldErrorsFromIssues(parsed.error.issues, lang),
        submitted,
      );
    }

    const baseUrl = await siteUrl();
    const result = await createUser(actor, parsed.data, async (token) => {
      const message = passwordLinkEmail({
        kind: "welcome",
        lang: parsed.data.preferredLanguage,
        name: parsed.data.displayName,
        link: passwordLinkUrl(baseUrl, token),
      });
      await sendMail({ to: parsed.data.email, ...message });
    });
    if (!result.ok) {
      const key = errorField[result.error];
      return errorState(
        lang,
        result.error,
        key ? { [key]: text(lang, result.error) } : {},
        submitted,
      );
    }

    await writeAuditLog({
      actorId: user.id,
      action: "user.create",
      entityType: "user",
      entityId: result.after.id,
      afterData: userAuditView(result.after),
    });
    revalidatePath("/users");
    redirect("/users?saved=created");
  }

  const isSelf = id === user.id;
  const parsed = isSelf
    ? updateSelfSchema.safeParse(submitted)
    : updateUserSchema.safeParse({
        ...submitted,
        isActive: submitted.isActive === "on",
      });
  if (!parsed.success) {
    return errorState(
      lang,
      "invalid_input",
      fieldErrorsFromIssues(parsed.error.issues, lang),
      submitted,
    );
  }

  const result = await updateUser(actor, id, parsed.data);
  if (!result.ok) {
    const key = errorField[result.error];
    return errorState(
      lang,
      result.error,
      key ? { [key]: text(lang, result.error) } : {},
      submitted,
    );
  }

  await writeAuditLog({
    actorId: user.id,
    action: "user.update",
    entityType: "user",
    entityId: id,
    beforeData: userAuditView(result.before),
    afterData: userAuditView(result.after),
  });
  // Role and status changes decide what a user can do, so each is logged on its own.
  if (result.before.roleCode !== result.after.roleCode) {
    await writeAuditLog({
      actorId: user.id,
      action: "user.role_change",
      entityType: "user",
      entityId: id,
      beforeData: { role: result.before.roleCode },
      afterData: { role: result.after.roleCode },
    });
  }
  if (result.before.isActive !== result.after.isActive) {
    await writeAuditLog({
      actorId: user.id,
      action: result.after.isActive ? "user.reactivate" : "user.deactivate",
      entityType: "user",
      entityId: id,
    });
  }

  revalidatePath("/users");
  revalidatePath(`/users/${id}`);
  redirect("/users?saved=updated");
}
