"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues } from "@/server/messages";
import { cancelSchema } from "./cancel-schema";
import { cancelSale } from "./cancel";

// Cancels a sale (reason required) and puts its stock back. Anyone with `sale.cancel`
// (Owner, Admin and Staff by default).
export async function cancelSaleAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const { user, denied } = await guard("sale.cancel");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return errorState(lang, "not_found");

  const submitted = { reason: String(formData.get("reason") ?? "").slice(0, 1000) };
  const parsed = cancelSchema.safeParse(submitted);
  if (!parsed.success) {
    return errorState(lang, "invalid_input", fieldErrorsFromIssues(parsed.error.issues, lang), submitted);
  }

  const result = await cancelSale({ id, reason: parsed.data.reason, actorId: user.id });
  if (!result.ok) return errorState(lang, result.error, {}, submitted);

  await writeAuditLog({
    actorId: user.id,
    action: "sale.cancel",
    entityType: "sale",
    entityId: id,
    beforeData: { status: "completed" },
    afterData: {
      status: "cancelled",
      receiptNumber: result.receiptNumber,
      total: result.total,
      reason: parsed.data.reason,
      // What went back into stock, "SKU:quantity".
      returns: result.returns,
    },
  });

  revalidatePath("/sales");
  revalidatePath(`/sales/${id}`);
  revalidatePath("/products");
  revalidatePath("/dashboard");
  redirect("/sales?saved=cancelled");
}
