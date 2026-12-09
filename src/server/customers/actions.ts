"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { customerSchema } from "./schema";
import { createCustomer, updateCustomer } from "./service";

const field = (formData: FormData, name: string, max: number) =>
  String(formData.get(name) ?? "").slice(0, max);

// Creates a customer, or updates one when the form includes its id. On success
// it redirects to the customer list.
export async function saveCustomer(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const idValue = formData.get("id");
  const id = typeof idValue === "string" && idValue ? idValue : null;

  // Anyone with customer.manage edits; only Owner and Admin (customer.create) add new ones.
  const { user, denied } = await guard(id ? "customer.manage" : "customer.create");
  if (denied) return denied;
  const lang = user.preferredLanguage;
  if (id && !z.uuid().safeParse(id).success) {
    return errorState(lang, "not_found");
  }

  const submitted: Record<string, string> = {
    name: field(formData, "name", 300),
    phone: field(formData, "phone", 60),
    customerGroupId: field(formData, "customerGroupId", 60),
    postalCode: field(formData, "postalCode", 30),
    address: field(formData, "address", 400),
    note: field(formData, "note", 700),
    isActive: formData.get("isActive") === "on" ? "on" : "off",
  };

  const parsed = customerSchema.safeParse({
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

  const result = id
    ? await updateCustomer(id, parsed.data)
    : await createCustomer(parsed.data);
  if (!result.ok) {
    const fieldErrors: Record<string, string> = {};
    if (result.error === "duplicate_phone") {
      fieldErrors.phone = text(lang, "duplicate_phone");
    }
    if (result.error === "invalid_group") {
      fieldErrors.customerGroupId = text(lang, "invalid_group");
    }
    return errorState(lang, result.error, fieldErrors, submitted);
  }

  await writeAuditLog({
    actorId: user.id,
    action: id ? "customer.update" : "customer.create",
    entityType: "customer",
    entityId: result.after.id,
    beforeData: result.before,
    afterData: result.after,
  });

  // The group decides which special prices apply, so a change is logged on its own.
  if (
    result.before &&
    result.before.customerGroupId !== result.after.customerGroupId
  ) {
    await writeAuditLog({
      actorId: user.id,
      action: "customer.group_change",
      entityType: "customer",
      entityId: result.after.id,
      beforeData: { customerGroupId: result.before.customerGroupId },
      afterData: { customerGroupId: result.after.customerGroupId },
    });
  }

  revalidatePath("/customers");
  revalidatePath(`/customers/${result.after.id}`);
  redirect(`/customers?saved=${id ? "updated" : "created"}`);
}
