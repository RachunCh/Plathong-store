import "server-only";

import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, productPacks, products, saleDiscounts, saleFees, saleItems, saleParcels, sales } from "@/db/schema";
import type { EditOrder } from "@/app/(app)/pos/register";
import type { Carrier, FeeCode, ParcelKind } from "./delivery";

// What an order holds of each product's stock (product id -> units; a pack counts its contents), when it
// can be edited. The editor and the checkout of the edit count it as available, since saving puts it back.
// How many of a set the editor lets be added with the + button; the server still checks the stock.
const EDIT_SET_LIMIT = 9999;

export async function heldStock(saleId: string): Promise<Map<string, number>> {
  const [sale] = await db
    .select({ status: sales.status, paymentMethod: sales.paymentMethod, deliveryStatus: sales.deliveryStatus })
    .from(sales)
    .where(eq(sales.id, saleId));
  const held = new Map<string, number>();
  if (!sale || sale.status !== "completed" || sale.paymentMethod !== "cod" || sale.deliveryStatus !== "preparing") return held;
  const items = await db
    .select({ productId: saleItems.productId, quantity: saleItems.quantity, packContents: saleItems.packContents })
    .from(saleItems)
    .where(eq(saleItems.saleId, saleId));
  for (const item of items) held.set(item.productId, (held.get(item.productId) ?? 0) + item.quantity * (item.packContents ?? 1));
  return held;
}

// What the order editor starts with: the order as it is now, only if it can be edited (completed,
// cash on delivery, still preparing). Only the fields the editor shows are returned.
export async function loadEditableOrder(id: string): Promise<EditOrder | null> {
  const [sale] = await db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      revision: sales.revision,
      status: sales.status,
      paymentMethod: sales.paymentMethod,
      deliveryStatus: sales.deliveryStatus,
      customerId: sales.customerId,
      customerName: sales.customerName,
      customerGroupName: sales.customerGroupName,
      customerPhone: customers.phone,
      discountAmount: sales.discountAmount,
      discountNote: sales.discountNote,
      printNote: sales.printNote,
      freeReason: sales.freeReason,
      freeNote: sales.freeNote,
      deliveryName: sales.deliveryName,
      deliveryPhone: sales.deliveryPhone,
      deliveryPostalCode: sales.deliveryPostalCode,
      deliveryAddress: sales.deliveryAddress,
      carrier: sales.carrier,
    })
    .from(sales)
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .where(eq(sales.id, id));
  if (!sale || sale.status !== "completed" || sale.paymentMethod !== "cod" || sale.deliveryStatus !== "preparing") return null;

  const [items, fees, discounts, parcelRows] = await Promise.all([
    db
      .select({
        productId: saleItems.productId,
        packId: saleItems.packId,
        packNameTh: saleItems.packNameTh,
        packNameJa: saleItems.packNameJa,
        packContents: saleItems.packContents,
        packInKg: saleItems.packInKg,
        setId: saleItems.setId,
        setNameTh: saleItems.setNameTh,
        setNameJa: saleItems.setNameJa,
        setCount: saleItems.setCount,
        unitPrice: saleItems.unitPrice,
        priceSource: saleItems.priceSource,
        quantity: saleItems.quantity,
        sku: saleItems.sku,
        nameTh: products.nameTh,
        nameJa: products.nameJa,
        soldByWeight: products.soldByWeight,
        stock: products.stockQuantity,
        standardPrice: products.standardPrice,
        packPrice: productPacks.price,
      })
      .from(saleItems)
      .innerJoin(products, eq(products.id, saleItems.productId))
      .leftJoin(productPacks, eq(productPacks.id, saleItems.packId))
      .where(eq(saleItems.saleId, id))
      .orderBy(asc(saleItems.position)),
    db.select({ code: saleFees.code, amount: saleFees.amount }).from(saleFees).where(eq(saleFees.saleId, id)),
    db.select({ rate: saleDiscounts.taxRatePercentage, type: saleDiscounts.type, value: saleDiscounts.value }).from(saleDiscounts).where(eq(saleDiscounts.saleId, id)),
    db.select({ kind: saleParcels.kind, deliveryFee: saleParcels.deliveryFee, extraFee: saleParcels.extraFee }).from(saleParcels).where(eq(saleParcels.saleId, id)).orderBy(asc(saleParcels.position)),
  ]);

  // What the order itself holds of each product: it is put back when saving, so it counts as available.
  const held = new Map<string, number>();
  for (const item of items) held.set(item.productId, (held.get(item.productId) ?? 0) + item.quantity * (item.packContents ?? 1));

  const feeTexts: Record<FeeCode, string> = { shipping: "", cool: "", cod: "" };
  for (const fee of fees) if (fee.code in feeTexts) feeTexts[fee.code as FeeCode] = String(fee.amount);

  // The parcels as typed. An older order had a shipping and a cool charge instead: they become one parcel
  // (cool when there was a cool charge) so the editor has nothing else to show.
  let parcels = parcelRows.map((parcel) => ({ kind: parcel.kind as ParcelKind, delivery: String(parcel.deliveryFee), extra: parcel.extraFee === null ? "" : String(parcel.extraFee) }));
  const legacyParcel = parcels.length === 0 && (feeTexts.shipping !== "" || feeTexts.cool !== "");
  if (legacyParcel) {
    parcels = [{ kind: feeTexts.cool !== "" ? "cool" : "normal", delivery: feeTexts.shipping, extra: feeTexts.cool }];
    feeTexts.shipping = "";
    feeTexts.cool = "";
  }

  return {
    saleId: sale.id,
    receiptNumber: sale.receiptNumber,
    revision: sale.revision,
    customer: sale.customerId ? { id: sale.customerId, name: sale.customerName ?? "", phone: sale.customerPhone, groupName: sale.customerGroupName ?? "" } : null,
    recipient: { name: sale.deliveryName ?? "", phone: sale.deliveryPhone ?? "", postalCode: sale.deliveryPostalCode ?? "", address: sale.deliveryAddress ?? "" },
    carrier: (sale.carrier ?? "other") as Carrier,
    // The sets of the order, each as one entry with what one set holds; the editor prices them again.
    sets: [
      ...items
        .filter((item) => item.setId !== null)
        .reduce((all, item) => {
          const entry = all.get(item.setId!) ?? {
            setId: item.setId!,
            nameTh: item.setNameTh ?? "",
            nameJa: item.setNameJa ?? "",
            qty: String(item.setCount ?? 1),
            available: EDIT_SET_LIMIT,
            items: [] as EditOrder["sets"][number]["items"],
          };
          entry.items.push({ sku: item.sku, nameTh: item.nameTh, nameJa: item.nameJa, quantity: item.quantity / (item.setCount ?? 1), price: item.unitPrice });
          return all.set(item.setId!, entry);
        }, new Map<string, EditOrder["sets"][number]>())
        .values(),
    ],
    lines: items.filter((item) => item.setId === null).map((item) => {
      const available = item.stock + (held.get(item.productId) ?? 0);
      const isPack = item.packId !== null;
      return {
        productId: item.productId,
        packId: item.packId,
        packNameTh: item.packNameTh,
        packNameJa: item.packNameJa,
        packContents: item.packContents,
        packInKg: Boolean(item.packInKg),
        free: item.priceSource === "free",
        sku: item.sku,
        nameTh: item.nameTh,
        nameJa: item.nameJa,
        soldByWeight: isPack ? false : item.soldByWeight,
        listPrice: isPack ? (item.packPrice ?? 0) : item.standardPrice,
        stock: isPack ? Math.floor(available / (item.packContents ?? 1)) : available,
        qty: String(item.quantity),
      };
    }),
    // The discount of each tax rate as it was typed. An older sale had one discount on the whole receipt: it
    // can't be split by rate, so it starts empty and the editor says how much it was.
    discounts: Object.fromEntries(discounts.map((entry) => [String(Number(entry.rate)), { kind: entry.type as "amount" | "percent", text: String(entry.value) }])),
    discountNote: sale.discountNote ?? "",
    printNote: sale.printNote ?? "",
    legacyDiscount: discounts.length === 0 ? sale.discountAmount : 0,
    fees: feeTexts,
    parcels,
    legacyParcel,
    free: { reason: (sale.freeReason ?? "gift") as "gift" | "manufacturer" | "other", note: sale.freeNote ?? "" },
  };
}
