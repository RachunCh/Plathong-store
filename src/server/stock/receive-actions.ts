"use server";

import { z } from "zod";
import { guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { type MessageCode, text } from "@/server/messages";
import { MAX_RECEIVE_LINES, type ReceiveError, receiveStock } from "./receive";
import { QUANTITY_PATTERN } from "./schema";

export type ReceiveResponse =
  | { status: "ok"; lines: { productId: string; sku: string; before: number; after: number; change: number }[] }
  | { status: "error"; message: string; productId?: string };

const MESSAGE: Record<ReceiveError, MessageCode> = {
  too_many_lines: "receive_too_many",
  empty: "receive_empty",
  invalid_quantity: "invalid_stock_quantity",
  duplicate_product: "receive_duplicate",
  not_found: "not_found",
  whole_quantity_only: "whole_quantity_only",
  stock_too_large: "stock_too_large",
};

// Quantities arrive as the text that was typed, so "1.5" and "1e3" are judged by the same rule as
// everywhere else (up to 3 decimals, no exponent).
const requestSchema = z.object({
  lines: z.array(z.object({ productId: z.uuid(), quantity: z.string().trim().regex(QUANTITY_PATTERN).transform(Number) })).max(MAX_RECEIVE_LINES),
  note: z.string().trim().max(500).transform((value) => (value === "" ? null : value)),
});

// Saves a stock receipt: the quantity of each chosen product is added to its stock.
export async function saveStockReceipt(request: unknown): Promise<ReceiveResponse> {
  const { user, denied } = await guard("inventory.adjust");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) {
    const tooMany = parsed.error.issues.some((issue) => issue.code === "too_big" && issue.path[0] === "lines");
    return { status: "error", message: text(lang, tooMany ? "receive_too_many" : "invalid_input") };
  }

  const result = await receiveStock({ lines: parsed.data.lines, note: parsed.data.note, actorId: user.id });
  if (!result.ok) return { status: "error", message: text(lang, MESSAGE[result.error]), productId: result.productId };

  await writeAuditLog({
    actorId: user.id,
    action: "inventory.receive",
    entityType: "stock",
    afterData: {
      products: result.lines.length,
      note: parsed.data.note,
      // "SKU:+quantity->stock after", for every product.
      items: result.lines.map((line) => `${line.sku}:+${line.change}->${line.after}`).join(","),
    },
  });
  // No revalidatePath here on purpose: it would also re-draw this page and replace its "Stock received"
  // screen. The products list and the dashboard are rendered fresh on every visit.
  return { status: "ok", lines: result.lines };
}
