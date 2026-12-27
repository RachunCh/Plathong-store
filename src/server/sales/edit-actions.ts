"use server";

import { guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { text } from "@/server/messages";
import { editSale } from "./edit";
import { EDIT_MESSAGES } from "./error-messages";
import { editSchema } from "./schema";
import { hasPermission } from "@/server/auth/session";

export type EditResponse =
  | { status: "ok"; saleId: string; receiptNumber: string; total: number; revision: number }
  | {
      status: "error";
      message: string;
      shortages?: { productId: string; sku: string; requested: number; available: number }[];
      productId?: string;
    };

// Saves a change to the items of a cash-on-delivery order that has not shipped. The register-like
// editor sends plain data (see `editSchema`): the order, every line it should have now, the discount and
// the delivery charges. Prices, tax and stock are worked out and checked on the server.
export async function saveOrderEdit(request: unknown): Promise<EditResponse> {
  const { user, denied } = await guard("sale.edit");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const parsed = editSchema.safeParse(request);
  if (!parsed.success) return { status: "error", message: text(lang, "sale_invalid_request") };
  const input = parsed.data;
  // Giving things away needs its own permission, here as at the register.
  if (input.lines.some((line) => line.free) && !hasPermission(user, "sale.free")) {
    return { status: "error", message: text(lang, "no_permission") };
  }

  const result = await editSale({ ...input, actorId: user.id });
  if (!result.ok) {
    return { status: "error", message: text(lang, EDIT_MESSAGES[result.error]), shortages: result.shortages, productId: result.productId };
  }

  await writeAuditLog({
    actorId: user.id,
    action: "sale.edit",
    entityType: "sale",
    entityId: input.saleId,
    beforeData: { receiptNumber: result.receiptNumber, total: result.before.total, lines: result.before.lines },
    afterData: {
      receiptNumber: result.receiptNumber,
      total: result.after.total,
      lines: result.after.lines,
      revision: result.revision,
      discountNote: input.discountNote?.trim() || null,
      printNote: input.printNote?.trim() || null,
      parcels: input.parcels.map((parcel) => `${parcel.kind}:${parcel.extraFee ?? 0}+${parcel.deliveryFee}`).join(",") || null,
      freeLines: result.freeLines || null,
    },
  });
  // No revalidatePath here on purpose: it would also re-draw the editor the person is looking at and
  // replace its "Changes saved" screen. The pages that show sales and stock are rendered fresh on every
  // visit, and the editor is keyed by the order's revision, so opening it again starts from the order as
  // it is now.
  return { status: "ok", saleId: input.saleId, receiptNumber: result.receiptNumber, total: result.after.total, revision: result.revision };
}
