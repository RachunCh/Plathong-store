import "server-only";

import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { saleDiscounts, saleFees, saleItems, saleParcels, saleRevisions, saleTaxLines, sales, userProfiles } from "@/db/schema";
import { getStoreDetails, type StoreDetails } from "@/server/settings/service";
import type { Carrier, Parcel, ParcelKind } from "./delivery";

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
  // The discount per tax rate (8% and 10% are given separately), highest rate first. Empty for an older
  // sale, which had one discount on the whole receipt (see discountType and discountValue).
  discounts: { ratePercentage: string; type: "amount" | "percent"; value: number; amount: number }[];
  // Why the discount was given: screen only, never on the paper.
  discountNote: string | null;
  // The cashier's note for the customer: printed on the A4 delivery note.
  printNote: string | null;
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
    // Set when the line is part of a set (Soup set x 2); its lines are next to each other.
    set: { nameJa: string; nameTh: string; count: number } | null;
    unitPrice: number;
    lineTotal: number;
    ratePercentage: string;
  }[];
  // The charges typed one by one (the COD fee; older sales also had shipping and cool delivery here).
  fees: { id: string; nameJa: string; nameTh: string; amount: number; ratePercentage: string }[];
  // The parcels of a home delivery in the order they were typed (see groupParcels for the delivery note).
  parcels: Parcel[];
  taxLines: { ratePercentage: string; taxableIncl: number; taxAmount: number }[];
  // 0 as first made; counts up each time the items of a cash-on-delivery order were changed.
  revision: number;
  revisedAt: string | null;
  // Where the delivery is (null for a pickup).
  deliveryStatus: "preparing" | "shipped" | "delivered" | null;
  // The versions before each change (screen only, never on paper): who and when, and the total it was.
  revisions: { revision: number; editedAt: string; editedByName: string | null; total: number }[];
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
      discountNote: sales.discountNote,
      printNote: sales.printNote,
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
      revision: sales.revision,
      revisedAt: sales.revisedAt,
      deliveryStatus: sales.deliveryStatus,
    })
    .from(sales)
    .leftJoin(userProfiles, eq(userProfiles.id, sales.cancelledBy))
    .where(eq(sales.id, id));
  if (!sale) return null;

  const [items, fees, taxLines, store, revisions, discounts, parcels] = await Promise.all([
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
        setNameJa: saleItems.setNameJa,
        setNameTh: saleItems.setNameTh,
        setCount: saleItems.setCount,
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
    sale.revision === 0
      ? Promise.resolve([] as { revision: number; editedAt: Date; snapshot: unknown; editedByName: string | null }[])
      : db
          .select({ revision: saleRevisions.revision, editedAt: saleRevisions.editedAt, snapshot: saleRevisions.snapshot, editedByName: userProfiles.displayName })
          .from(saleRevisions)
          .leftJoin(userProfiles, eq(userProfiles.id, saleRevisions.editedBy))
          .where(eq(saleRevisions.saleId, id))
          .orderBy(asc(saleRevisions.revision)),
    db
      .select({ ratePercentage: saleDiscounts.taxRatePercentage, type: saleDiscounts.type, value: saleDiscounts.value, amount: saleDiscounts.amount })
      .from(saleDiscounts)
      .where(eq(saleDiscounts.saleId, id)),
    db
      .select({ kind: saleParcels.kind, deliveryFee: saleParcels.deliveryFee, extraFee: saleParcels.extraFee })
      .from(saleParcels)
      .where(eq(saleParcels.saleId, id))
      .orderBy(asc(saleParcels.position)),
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
    discounts: discounts
      .map((entry) => ({ ...entry, type: entry.type as "amount" | "percent" }))
      .sort((a, b) => Number(b.ratePercentage) - Number(a.ratePercentage)),
    discountNote: sale.discountNote,
    printNote: sale.printNote,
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
    revision: sale.revision,
    revisedAt: sale.revisedAt ? sale.revisedAt.toISOString() : null,
    deliveryStatus: sale.deliveryStatus as ReceiptData["deliveryStatus"],
    revisions: revisions.map((row) => ({
      revision: row.revision,
      editedAt: row.editedAt.toISOString(),
      editedByName: row.editedByName,
      total: Number((row.snapshot as { total?: number }).total ?? 0),
    })),
    items: items.map(({ priceSource, packNameJa, packNameTh, packContents, packInKg, setNameJa, setNameTh, setCount, ...item }) => ({
      ...item,
      free: priceSource === "free",
      set: setNameJa !== null && setNameTh !== null && setCount !== null ? { nameJa: setNameJa, nameTh: setNameTh, count: setCount } : null,
      pack:
        packNameJa !== null && packNameTh !== null && packContents !== null
          ? { nameJa: packNameJa, nameTh: packNameTh, contents: packContents, inKg: Boolean(packInKg) }
          : null,
    })),
    fees,
    parcels: parcels.map((parcel) => ({ ...parcel, kind: parcel.kind as ParcelKind })),
    taxLines,
    cancellation:
      sale.cancelledAt && sale.cancelReason
        ? { at: sale.cancelledAt.toISOString(), reason: sale.cancelReason, byName: sale.cancelledByName }
        : null,
    store,
  };
}
