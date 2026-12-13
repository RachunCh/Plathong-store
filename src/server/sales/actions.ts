"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import type { Lang } from "@/lib/language";
import { getDeliveryDetails } from "@/server/customers/service";
import { hasPermission } from "@/server/auth/session";
import { type MessageCode, text } from "@/server/messages";
import { type CheckoutError, checkout } from "./checkout";
import { type Quote, quoteSale } from "./quote";
import { checkoutSchema, quoteSchema } from "./schema";

export type CheckoutResponse =
  | {
      status: "ok";
      saleId: string;
      receiptNumber: string;
      subtotal: number;
      discountAmount: number;
      total: number;
      changeGiven: number | null;
    }
  | {
      status: "error";
      message: string;
      // For "not enough stock": what is left of each product, so the register can fix the cart.
      shortages?: { productId: string; sku: string; requested: number; available: number }[];
      // The product a refusal is about, when there is one.
      productId?: string;
    };

const MESSAGE: Record<CheckoutError, MessageCode> = {
  empty_cart: "sale_empty_cart",
  too_many_lines: "sale_too_many_lines",
  invalid_quantity: "sale_invalid_quantity",
  invalid_price: "sale_invalid_price",
  sale_too_large: "sale_too_large",
  invalid_discount: "sale_invalid_discount",
  discount_too_large: "sale_discount_too_large",
  product_not_found: "sale_product_missing",
  product_inactive: "sale_product_inactive",
  pack_not_found: "sale_pack_missing",
  customer_not_found: "sale_customer_missing",
  customer_inactive: "sale_customer_inactive",
  whole_quantity_only: "sale_whole_quantity_only",
  out_of_stock: "sale_out_of_stock",
  cash_too_low: "sale_cash_too_low",
  invalid_delivery: "sale_invalid_delivery",
  invalid_fees: "sale_invalid_fees",
  cod_requires_delivery: "sale_cod_requires_delivery",
  free_reason_required: "sale_free_reason_required",
  fee_tax_rate_missing: "sale_fee_tax_rate_missing",
};

export type QuoteResponse = { status: "ok"; quote: Quote } | { status: "error"; message: string };

// The prices, tax and total for the cart, for the register to display. Saves nothing.
export async function quoteCart(request: unknown): Promise<QuoteResponse> {
  const { user, denied } = await guard("sale.create");
  if (denied) return { status: "error", message: denied.message };
  const parsed = quoteSchema.safeParse(request);
  if (!parsed.success) return { status: "error", message: text(user.preferredLanguage, "sale_invalid_request") };
  return { status: "ok", quote: await quoteSale(parsed.data) };
}

export type DeliveryPrefill = { name: string; phone: string; postalCode: string; address: string };

// A customer's saved delivery details, for the register to fill in its delivery form.
// Only for people who may see customers, and only these four fields leave the server.
export async function customerDeliveryDetails(customerId: unknown): Promise<DeliveryPrefill | null> {
  const { user, denied } = await guard("sale.create");
  if (denied || !user || !hasPermission(user, "customer.view")) return null;
  const parsed = z.uuid().safeParse(customerId);
  if (!parsed.success) return null;
  const row = await getDeliveryDetails(parsed.data);
  return row ? { name: row.name, phone: row.phone ?? "", postalCode: row.postalCode ?? "", address: row.address ?? "" } : null;
}

const error = (lang: Lang, code: MessageCode): CheckoutResponse => ({ status: "error", message: text(lang, code) });

// Pays for the cart. Called by the register with plain data (see `checkoutSchema`).
export async function checkoutSale(request: unknown): Promise<CheckoutResponse> {
  const { user, denied } = await guard("sale.create");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const parsed = checkoutSchema.safeParse(request);
  if (!parsed.success) return error(lang, "sale_invalid_request");
  const input = parsed.data;
  // Giving items away needs its own permission, checked here and not only hidden in the register.
  if (input.lines.some((line) => line.free) && !hasPermission(user, "sale.free")) return error(lang, "no_permission");

  const result = await checkout({ ...input, actorId: user.id });
  if (!result.ok) {
    return {
      status: "error",
      message: text(lang, MESSAGE[result.error]),
      shortages: result.shortages,
      productId: result.productId,
    };
  }

  // A repeat of a payment that already went through is not recorded or announced again.
  if (!result.replayed) {
    await writeAuditLog({
      actorId: user.id,
      action: "sale.create",
      entityType: "sale",
      entityId: result.saleId,
      afterData: {
        receiptNumber: result.receiptNumber,
        total: result.total,
        discountAmount: result.discountAmount,
        paymentMethod: input.payment.method,
        // No address here: the audit log keeps who and how much, not where people live.
        fulfillment: input.fulfillment.type,
        carrier: input.fulfillment.type === "delivery" ? input.fulfillment.carrier : null,
        fees: input.fees.map((fee) => fee.code).join(",") || null,
        lines: input.lines.length,
        weights: result.weights,
        packs: result.packs,
        freeLines: result.freeLines || null,
        freeReason: result.freeLines > 0 ? (input.free?.reason ?? null) : null,
        freeNote: result.freeLines > 0 && input.free?.reason === "other" ? input.free.note.trim() : null,
        customerId: input.customerId,
      },
    });
    // Giving things away is logged on its own too, so it is easy to find and review.
    if (result.freeLines > 0) {
      await writeAuditLog({
        actorId: user.id,
        action: "sale.free",
        entityType: "sale",
        entityId: result.saleId,
        afterData: {
          receiptNumber: result.receiptNumber,
          freeLines: result.freeLines,
          freeReason: input.free?.reason ?? null,
          freeNote: input.free?.reason === "other" ? input.free.note.trim() : null,
        },
      });
    }
    revalidatePath("/products");
    revalidatePath("/dashboard");
  }

  return {
    status: "ok",
    saleId: result.saleId,
    receiptNumber: result.receiptNumber,
    subtotal: result.subtotal,
    discountAmount: result.discountAmount,
    total: result.total,
    changeGiven: result.changeGiven,
  };
}
