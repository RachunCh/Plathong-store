"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard, successState } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { taxRateSchema } from "./schema";
import { createTaxRate, setDefaultTaxRate, updateTaxRate } from "./service";

// Creates a tax rate, or updates one when the form includes its id. On success it
// goes back to the list.
export async function saveTaxRate(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("tax.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const idValue = formData.get("id");
  const id = typeof idValue === "string" && idValue ? idValue : null;
  if (id && !z.uuid().safeParse(id).success) {
    return errorState(lang, "not_found");
  }

  const submitted = {
    nameTh: String(formData.get("nameTh") ?? "").slice(0, 200),
    nameJa: String(formData.get("nameJa") ?? "").slice(0, 200),
    ratePercentage: String(formData.get("ratePercentage") ?? "").slice(0, 20),
    isActive: formData.get("isActive") === "on" ? "on" : "off",
  };

  const parsed = taxRateSchema.safeParse({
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
    ? await updateTaxRate(id, parsed.data)
    : await createTaxRate(parsed.data);

  if (!result.ok) {
    const fieldErrors: Record<string, string> =
      result.error === "duplicate_rate" || result.error === "rate_locked"
        ? { ratePercentage: text(lang, result.error) }
        : {};
    return errorState(lang, result.error, fieldErrors, submitted);
  }

  await writeAuditLog({
    actorId: user.id,
    action: id ? "tax_rate.update" : "tax_rate.create",
    entityType: "tax_rate",
    entityId: result.after.id,
    beforeData: result.before,
    afterData: result.after,
  });

  revalidatePath("/tax-rates");
  revalidatePath(`/tax-rates/${result.after.id}`);
  redirect(`/tax-rates?saved=${id ? "updated" : "created"}`);
}

// Makes a rate the one new products start with.
export async function chooseDefaultTaxRate(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("tax.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return errorState(lang, "not_found");

  const result = await setDefaultTaxRate(id);
  if (!result.ok) return errorState(lang, result.error);

  await writeAuditLog({
    actorId: user.id,
    action: "tax_rate.set_default",
    entityType: "tax_rate",
    entityId: result.after.id,
    beforeData: result.before,
    afterData: result.after,
  });

  revalidatePath("/tax-rates");
  revalidatePath("/products", "layout");
  return successState(lang, "saved");
}
