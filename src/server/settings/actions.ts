"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues } from "@/server/messages";
import { storeSettingsSchema } from "./schema";
import { saveStoreSettings } from "./service";

const field = (formData: FormData, name: string, max: number) => String(formData.get(name) ?? "").slice(0, max);

// Saves the store details printed on receipts. Owner only (`settings.manage`).
export async function saveSettings(_previousState: FormState, formData: FormData): Promise<FormState> {
  const { user, denied } = await guard("settings.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const submitted = {
    companyNameJa: field(formData, "companyNameJa", 300),
    companyNameEn: field(formData, "companyNameEn", 300),
    postalCode: field(formData, "postalCode", 30),
    addressJa: field(formData, "addressJa", 600),
    addressEn: field(formData, "addressEn", 600),
    phone: field(formData, "phone", 60),
    email: field(formData, "email", 300),
    tNumber: field(formData, "tNumber", 40),
  };
  const parsed = storeSettingsSchema.safeParse(submitted);
  if (!parsed.success) {
    return errorState(lang, "invalid_input", fieldErrorsFromIssues(parsed.error.issues, lang), submitted);
  }

  const result = await saveStoreSettings(parsed.data);
  if (!result.ok) return errorState(lang, "unexpected", {}, submitted);

  await writeAuditLog({
    actorId: user.id,
    action: "settings.update",
    entityType: "settings",
    beforeData: result.before,
    afterData: result.after,
  });

  revalidatePath("/settings");
  redirect("/settings?saved=updated");
}
