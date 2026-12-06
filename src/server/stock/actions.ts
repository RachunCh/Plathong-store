"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard, successState } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { adjustmentSchema, stockInSchema } from "./schema";
import { recordStockMovement } from "./service";

const field = (formData: FormData, name: string, max: number) =>
  String(formData.get(name) ?? "").slice(0, max);

// Adds stock (stock in) or corrects it to a counted quantity (adjustment).
export async function saveStockMovement(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("inventory.adjust");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const productId = field(formData, "productId", 60);
  if (!z.uuid().safeParse(productId).success) {
    return errorState(lang, "not_found");
  }

  // The type must be named explicitly: an unknown value is an error, never a
  // silent "stock in".
  const modeValue = field(formData, "mode", 20);
  if (modeValue !== "stock_in" && modeValue !== "adjustment") {
    return errorState(lang, "invalid_input");
  }
  const mode = modeValue;
  const submitted = {
    mode,
    quantity: field(formData, "quantity", 20),
    note: field(formData, "note", 600),
  };

  const parsed = (mode === "adjustment" ? adjustmentSchema : stockInSchema).safeParse(
    submitted,
  );
  if (!parsed.success) {
    return errorState(
      lang,
      "invalid_input",
      fieldErrorsFromIssues(parsed.error.issues, lang),
      submitted,
    );
  }

  const result = await recordStockMovement({
    productId,
    mode: parsed.data.mode,
    quantity: parsed.data.quantity,
    note: parsed.data.note,
    actorId: user.id,
  });
  if (!result.ok) {
    const fieldErrors: Record<string, string> =
      result.error === "not_found" ? {} : { quantity: text(lang, result.error) };
    return errorState(lang, result.error, fieldErrors, submitted);
  }

  await writeAuditLog({
    action: mode === "adjustment" ? "inventory.adjust" : "inventory.stock_in",
    entityType: "product",
    entityId: productId,
    actorId: user.id,
    beforeData: { sku: result.sku, stockQuantity: result.before },
    afterData: {
      sku: result.sku,
      stockQuantity: result.after,
      change: result.change,
      note: parsed.data.note,
    },
  });

  revalidatePath("/products");
  revalidatePath(`/products/${productId}/stock`);
  return successState(lang, "stock_recorded");
}
