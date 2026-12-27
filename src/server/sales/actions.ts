"use server";

import { z } from "zod";
import { guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import type { Lang } from "@/lib/language";
import { getDeliveryDetails } from "@/server/customers/service";
import { hasPermission } from "@/server/auth/session";
import { type MessageCode, text } from "@/server/messages";
import { CHECKOUT_MESSAGES as MESSAGE } from "./error-messages";
import { checkout } from "./checkout";
import { type Quote, quoteSale } from "./quote";
import { heldStock } from "./edit-load";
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


export type QuoteResponse = { status: "ok"; quote: Quote } | { status: "error"; message: string };

// The prices, tax and total for the cart, for the register to display. Saves nothing.
export async function quoteCart(request: unknown): Promise<QuoteResponse> {
  const { user, denied } = await guard("sale.create");
  if (denied) return { status: "error", message: denied.message };
  const parsed = quoteSchema.safeParse(request);
  if (!parsed.success) return { status: "error", message: text(user.preferredLanguage, "sale_invalid_request") };
  // The order editor counts what the order itself holds as available (only for people who may edit it).
  let giveBack: Map<string, number> | undefined;
  if (parsed.data.editSaleId) {
    if (!hasPermission(user, "sale.edit")) return { status: "error", message: text(user.preferredLanguage, "no_permission") };
    giveBack = await heldStock(parsed.data.editSaleId);
  }
  return { status: "ok", quote: await quoteSale({ ...parsed.data, giveBack }) };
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
        discountNote: result.discountAmount > 0 || input.discount.type === "rates" ? (input.discountNote?.trim() || null) : null,
        printNote: input.printNote?.trim() || null,
        paymentMethod: input.payment.method,
        // No address here: the audit log keeps who and how much, not where people live.
        fulfillment: input.fulfillment.type,
        carrier: input.fulfillment.type === "delivery" ? input.fulfillment.carrier : null,
        fees: input.fees.map((fee) => fee.code).join(",") || null,
        // "freeze:600+200" = a freeze parcel with its additional fee and delivery fee, in order.
        parcels: input.parcels.map((parcel) => `${parcel.kind}:${parcel.extraFee ?? 0}+${parcel.deliveryFee}`).join(",") || null,
        lines: input.lines.length + input.sets.length,
        sets: result.sets,
        weights: result.weights,
        packs: result.packs,
        freeLines: result.freeLines || null,
        freeReason: result.freeLines > 0 ? (input.free?.reason ?? null) : null,
        freeNote: result.freeLines > 0 ? (input.free?.note.trim() ?? null) : null,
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
          freeNote: input.free?.note.trim() ?? null,
        },
      });
    }
    // No revalidatePath here on purpose: it would also re-draw the register and replace its "sale done"
    // screen. The products list and the dashboard are rendered fresh on every visit.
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
