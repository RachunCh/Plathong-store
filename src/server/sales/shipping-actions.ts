"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues } from "@/server/messages";
import { shippingSchema } from "./shipping-schema";
import { updateShipping } from "./shipping";

// Saves the carrier, tracking number and delivery status of a delivery sale, then goes
// back to the sales list. Anyone who can sell (`sale.create`) may do it.
export async function saveShipping(_previousState: FormState, formData: FormData): Promise<FormState> {
  const { user, denied } = await guard("sale.create");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return errorState(lang, "not_found");

  const submitted = {
    carrier: String(formData.get("carrier") ?? "").slice(0, 30),
    trackingNumber: String(formData.get("trackingNumber") ?? "").slice(0, 100),
    deliveryStatus: String(formData.get("deliveryStatus") ?? "").slice(0, 30),
  };
  const parsed = shippingSchema.safeParse(submitted);
  if (!parsed.success) {
    return errorState(lang, "invalid_input", fieldErrorsFromIssues(parsed.error.issues, lang), submitted);
  }

  const result = await updateShipping(id, parsed.data);
  if (!result.ok) return errorState(lang, result.error, {}, submitted);

  await writeAuditLog({
    actorId: user.id,
    action: "sale.shipping_update",
    entityType: "sale",
    entityId: id,
    beforeData: result.before,
    afterData: result.after,
  });

  revalidatePath("/sales");
  revalidatePath(`/sales/${id}/shipping`);
  redirect("/sales?saved=shipping");
}
