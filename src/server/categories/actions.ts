"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { categorySchema } from "@/server/products/schema";
import { createCategory, updateCategory } from "./service";

// Creates a category, or updates one when the form includes its id. On success it
// goes back to the list.
export async function saveCategory(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("product.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const idValue = formData.get("id");
  const id = typeof idValue === "string" && idValue ? idValue : null;
  if (id && !z.uuid().safeParse(id).success) {
    return errorState(lang, "not_found");
  }

  const submitted = {
    nameTh: String(formData.get("nameTh") ?? "").slice(0, 300),
    nameJa: String(formData.get("nameJa") ?? "").slice(0, 300),
    sortOrder: String(formData.get("sortOrder") ?? "").slice(0, 10),
    isActive: formData.get("isActive") === "on" ? "on" : "off",
  };

  const parsed = categorySchema.safeParse({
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
    ? await updateCategory(id, parsed.data)
    : await createCategory(parsed.data);

  if (!result.ok) {
    const fieldErrors: Record<string, string> =
      result.error === "duplicate_name"
        ? { nameTh: text(lang, "duplicate_name"), nameJa: text(lang, "duplicate_name") }
        : {};
    return errorState(lang, result.error, fieldErrors, submitted);
  }

  await writeAuditLog({
    actorId: user.id,
    action: id ? "category.update" : "category.create",
    entityType: "category",
    entityId: result.after.id,
    beforeData: result.before,
    afterData: result.after,
  });

  revalidatePath("/categories");
  revalidatePath(`/categories/${result.after.id}`);
  redirect(`/categories?saved=${id ? "updated" : "created"}`);
}
