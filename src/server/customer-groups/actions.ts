"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { customerGroupSchema } from "./schema";
import {
  createCustomerGroup,
  deleteCustomerGroup as deleteGroup,
  renameCustomerGroup,
} from "./service";

function readId(formData: FormData): string | null {
  const value = formData.get("id");
  return typeof value === "string" && z.uuid().safeParse(value).success
    ? value
    : null;
}

// Creates a group, or renames one when the form includes its id. On success it
// goes back to the list.
export async function saveCustomerGroup(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("customer_group.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const hasId = Boolean(formData.get("id"));
  const id = readId(formData);
  if (hasId && !id) return errorState(lang, "not_found");

  const submitted = { name: String(formData.get("name") ?? "").slice(0, 200) };

  const parsed = customerGroupSchema.safeParse(submitted);
  if (!parsed.success) {
    return errorState(
      lang,
      "invalid_input",
      fieldErrorsFromIssues(parsed.error.issues, lang),
      submitted,
    );
  }

  const result = id
    ? await renameCustomerGroup(id, parsed.data)
    : await createCustomerGroup(parsed.data);

  if (!result.ok) {
    const fieldErrors: Record<string, string> =
      result.error === "duplicate_name"
        ? { name: text(lang, "duplicate_name") }
        : {};
    return errorState(lang, result.error, fieldErrors, submitted);
  }

  await writeAuditLog({
    actorId: user.id,
    action: id ? "customer_group.rename" : "customer_group.create",
    entityType: "customer_group",
    entityId: result.after.id,
    beforeData: result.before,
    afterData: result.after,
  });

  revalidatePath("/customer-groups");
  revalidatePath(`/customer-groups/${result.after.id}`);
  redirect(`/customer-groups?saved=${id ? "updated" : "created"}`);
}

export async function deleteCustomerGroup(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("customer_group.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const id = readId(formData);
  if (!id) return errorState(lang, "not_found");

  const result = await deleteGroup(id);
  if (!result.ok) return errorState(lang, result.error);

  await writeAuditLog({
    actorId: user.id,
    action: "customer_group.delete",
    entityType: "customer_group",
    entityId: result.group.id,
    beforeData: result.group,
    afterData: { removedSpecialPrices: result.removedPriceCount },
  });

  revalidatePath("/customer-groups");
  redirect("/customer-groups?saved=deleted");
}
