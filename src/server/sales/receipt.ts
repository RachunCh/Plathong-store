import "server-only";

import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { saleFees, saleItems, saleTaxLines, sales, userProfiles } from "@/db/schema";
import { getStoreDetails, type StoreDetails } from "@/server/settings/service";
import type { Carrier } from "./delivery";

// Exactly what the printed receipt and delivery note show; nothing else leaves the server
// (no user ids, request ids or other internal fields).
export type ReceiptData = {
  id: string;
  receiptNumber: string;
  status: "completed" | "cancelled";
  createdAt: string;
  customerName: string | null;
  subtotal: number;
  discountType: "none" | "amount" | "percent";
  discountValue: number;
  discountAmount: number;
  total: number;
  paymentMethod: "cash" | "bank_transfer" | "cod";
  cashReceived: number | null;
  changeGiven: number | null;
  delivery: {
    name: string;
    phone: string;
    postalCode: string;
    address: string;
    carrier: Carrier;
    trackingNumber: string | null;
  } | null;
  // Why some lines were free (gift, manufacturer, other + note), when there were any.
  free: { reason: "gift" | "manufacturer" | "other"; note: string | null } | null;
  items: {
    id: string;
    nameJa: string;
    nameTh: string;
    quantity: number;
    soldByWeight: boolean;
    // Given away free (¥0).
    free: boolean;
    // Set when a pack was sold (Box of 10): quantity then counts packs.
    pack: { nameJa: string; nameTh: string; contents: number; inKg: boolean } | null;
    unitPrice: number;
    lineTotal: number;
    ratePercentage: string;
  }[];
  fees: { id: string; nameJa: string; nameTh: string; amount: number; ratePercentage: string }[];
  taxLines: { ratePercentage: string; taxableIncl: number; taxAmount: number }[];
  // Shown on the screen only (never on the printed paper).
  cancellation: { at: string; reason: string; byName: string | null } | null;
  store: StoreDetails | null;
};

export async function getReceipt(id: string): Promise<ReceiptData | null> {
  const [sale] = await db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      status: sales.status,
      createdAt: sales.createdAt,
      customerName: sales.customerName,
      subtotal: sales.subtotal,
      discountType: sales.discountType,
      discountValue: sales.discountValue,
      discountAmount: sales.discountAmount,
      total: sales.total,
      paymentMethod: sales.paymentMethod,
      cashReceived: sales.cashReceived,
      changeGiven: sales.changeGiven,
      fulfillment: sales.fulfillment,
      deliveryName: sales.deliveryName,
      deliveryPhone: sales.deliveryPhone,
      deliveryPostalCode: sales.deliveryPostalCode,
      deliveryAddress: sales.deliveryAddress,
      carrier: sales.carrier,
      trackingNumber: sales.trackingNumber,
      cancelledAt: sales.cancelledAt,
      cancelReason: sales.cancelReason,
      freeReason: sales.freeReason,
      freeNote: sales.freeNote,
      cancelledByName: userProfiles.displayName,
    })
    .from(sales)
    .leftJoin(userProfiles, eq(userProfiles.id, sales.cancelledBy))
    .where(eq(sales.id, id));
  if (!sale) return null;

  const [items, fees, taxLines, store] = await Promise.all([
    db
      .select({
        id: saleItems.id,
        nameJa: saleItems.nameJa,
        nameTh: saleItems.nameTh,
        quantity: saleItems.quantity,
        soldByWeight: saleItems.soldByWeight,
        priceSource: saleItems.priceSource,
        packNameJa: saleItems.packNameJa,
        packNameTh: saleItems.packNameTh,
        packContents: saleItems.packContents,
        packInKg: saleItems.packInKg,
        unitPrice: saleItems.unitPrice,
        lineTotal: saleItems.lineTotal,
        ratePercentage: saleItems.taxRatePercentage,
      })
      .from(saleItems)
      .where(eq(saleItems.saleId, id))
      .orderBy(asc(saleItems.position)),
    db
      .select({
        id: saleFees.id,
        nameJa: saleFees.nameJa,
        nameTh: saleFees.nameTh,
        amount: saleFees.amount,
        ratePercentage: saleFees.taxRatePercentage,
      })
      .from(saleFees)
      .where(eq(saleFees.saleId, id))
      .orderBy(asc(saleFees.position)),
    db
      .select({
        ratePercentage: saleTaxLines.taxRatePercentage,
        taxableIncl: saleTaxLines.taxableIncl,
        taxAmount: saleTaxLines.taxAmount,
      })
      .from(saleTaxLines)
      .where(eq(saleTaxLines.saleId, id)),
    getStoreDetails(),
  ]);

  return {
    id: sale.id,
    receiptNumber: sale.receiptNumber,
    status: sale.status as ReceiptData["status"],
    createdAt: sale.createdAt.toISOString(),
    customerName: sale.customerName,
    subtotal: sale.subtotal,
    discountType: sale.discountType as ReceiptData["discountType"],
    discountValue: sale.discountValue,
    discountAmount: sale.discountAmount,
    total: sale.total,
    paymentMethod: sale.paymentMethod as ReceiptData["paymentMethod"],
    cashReceived: sale.cashReceived,
    changeGiven: sale.changeGiven,
    delivery:
      sale.fulfillment === "delivery" && sale.carrier
        ? {
            name: sale.deliveryName ?? "",
            phone: sale.deliveryPhone ?? "",
            postalCode: sale.deliveryPostalCode ?? "",
            address: sale.deliveryAddress ?? "",
            carrier: sale.carrier as Carrier,
            trackingNumber: sale.trackingNumber,
          }
        : null,
    free: sale.freeReason ? { reason: sale.freeReason as "gift" | "manufacturer" | "other", note: sale.freeNote } : null,
    items: items.map(({ priceSource, packNameJa, packNameTh, packContents, packInKg, ...item }) => ({
      ...item,
      free: priceSource === "free",
      pack:
        packNameJa !== null && packNameTh !== null && packContents !== null
          ? { nameJa: packNameJa, nameTh: packNameTh, contents: packContents, inKg: Boolean(packInKg) }
          : null,
    })),
    fees,
    taxLines,
    cancellation:
      sale.cancelledAt && sale.cancelReason
        ? { at: sale.cancelledAt.toISOString(), reason: sale.cancelReason, byName: sale.cancelledByName }
        : null,
    store,
  };
}
