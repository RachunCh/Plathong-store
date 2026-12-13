import "server-only";

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, receiptCounters, saleFees, saleItems, saleTaxLines, sales, stockMovements } from "@/db/schema";
import { type SaleCustomer, type SalePack, loadCustomer, loadFeeRate, loadGroupPrices, loadPackGroupPrices, loadPacks, loadProducts } from "./cart";
import { FREE_REASONS, type FreeReason } from "./free";
import { type LineRequest, mergeLines, stockMilli } from "./lines";
import { roundQuantity } from "@/server/stock/schema";
import { type CalcError, type Discount, MAX_LINES, MAX_SUBTOTAL, calculateSale, changeFor } from "./calc";
import { CARRIERS, type Carrier, FEE_CODES, FEE_NAMES, type FeeCode, type Recipient, cleanRecipient } from "./delivery";

export type CheckoutInput = {
  // One id per attempt to pay (see `sales.requestId`).
  requestId: string;
  // What the customer is buying: a product, optionally one of its packs, and how many. There are no
  // prices here on purpose: the server looks every price up itself.
  lines: LineRequest[];
  customerId: string | null;
  discount: Discount;
  // Why the free lines (the ones with `free: true`) are given away. Required when there is one.
  free?: FreeReason | null;
  // Store pickup (the default), or home delivery to someone, by a carrier.
  fulfillment?: { type: "pickup" } | { type: "delivery"; recipient: Recipient; carrier: Carrier };
  // Delivery charges, tax-included yen each, at the standard 10% rate. Delivery only.
  fees?: { code: FeeCode; amount: number }[];
  // "cod" is cash on delivery: the carrier collects it, nothing is taken here. Delivery only.
  payment: { method: "cash"; cashReceived: number } | { method: "bank_transfer" } | { method: "cod" };
  actorId: string;
  // Only for tests: which moment counts as "now" for the receipt number's year.
  now?: Date;
};

export type Shortage = { productId: string; sku: string; requested: number; available: number };

export type CheckoutError =
  | CalcError
  | "product_not_found"
  | "product_inactive"
  | "pack_not_found"
  | "customer_not_found"
  | "customer_inactive"
  | "whole_quantity_only"
  | "out_of_stock"
  | "cash_too_low"
  | "invalid_delivery"
  | "invalid_fees"
  | "cod_requires_delivery"
  | "free_reason_required"
  | "fee_tax_rate_missing";

export type CheckoutResult =
  | {
      ok: true;
      saleId: string;
      receiptNumber: string;
      subtotal: number;
      discountAmount: number;
      total: number;
      changeGiven: number | null;
      // The weights of the products sold by weight, "SKU:0.435,SKU2:1.2" (for the audit log).
      weights: string | null;
      // The packs sold, "SKU:name×count" (for the audit log).
      packs: string | null;
      // How many lines were given away free.
      freeLines: number;
      // True when this request had already been paid (a repeat send); nothing new was made.
      replayed: boolean;
    }
  | { ok: false; error: CheckoutError; shortages?: Shortage[]; productId?: string };

const fail = (error: CheckoutError, extra: { shortages?: Shortage[]; productId?: string } = {}): CheckoutResult => ({
  ok: false,
  error,
  ...extra,
});

// Receipt numbers restart every year, counted in shop time.
export function receiptYear(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", year: "numeric" }).format(now));
}

export const formatReceiptNumber = (year: number, number: number) =>
  `${year}-${String(number).padStart(6, "0")}`;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function findByRequest(tx: Tx, requestId: string): Promise<CheckoutResult | null> {
  const [existing] = await tx
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      subtotal: sales.subtotal,
      discountAmount: sales.discountAmount,
      total: sales.total,
      changeGiven: sales.changeGiven,
    })
    .from(sales)
    .where(eq(sales.requestId, requestId));
  return existing
    ? {
        ok: true,
        saleId: existing.id,
        receiptNumber: existing.receiptNumber,
        subtotal: existing.subtotal,
        discountAmount: existing.discountAmount,
        total: existing.total,
        changeGiven: existing.changeGiven,
        weights: null,
        packs: null,
        freeLines: 0,
        replayed: true,
      }
    : null;
}

// Makes a sale in one transaction: every price is looked up here, the products are locked
// and their stock checked, the stock is taken off, and the sale, its lines, its tax lines
// and the stock history are saved together. If anything is wrong nothing at all is saved.
export async function checkout(input: CheckoutInput): Promise<CheckoutResult> {
  // The same product (and pack) on two lines is one line. Each quantity is checked as typed (before
  // adding), so a value with too many decimals can't be quietly rounded into a valid one.
  const merged = mergeLines(input.lines);
  for (const line of merged) if (!line.valid) return fail("invalid_quantity", { productId: line.productId });
  const wanted = new Map(merged.map((line) => [line.key, { ...line, quantity: line.milli / 1000 }]));
  if (wanted.size === 0) return fail("empty_cart");
  if (wanted.size > MAX_LINES) return fail("too_many_lines");
  // Free lines need a reason (gift, for the manufacturer, or other with a note).
  const anyFree = merged.some((line) => line.free);
  const freeNote = input.free?.note.trim() ?? "";
  if (anyFree && (!input.free || !FREE_REASONS.includes(input.free.reason) || (input.free.reason === "other" && freeNote === ""))) {
    return fail("free_reason_required");
  }
  const productIds = [...new Set(merged.map((line) => line.productId))];
  const packIds = [...new Set(merged.flatMap((line) => (line.packId ? [line.packId] : [])))];

  // Delivery rules, checked before anything is read or locked.
  const fees = input.fees ?? [];
  let delivery: { recipient: Recipient; carrier: Carrier } | null = null;
  if (input.fulfillment?.type === "delivery") {
    const recipient = cleanRecipient(input.fulfillment.recipient);
    if (!recipient || !CARRIERS.includes(input.fulfillment.carrier)) return fail("invalid_delivery");
    delivery = { recipient, carrier: input.fulfillment.carrier };
  } else {
    if (fees.length > 0) return fail("invalid_fees");
    if (input.payment.method === "cod") return fail("cod_requires_delivery");
  }
  const feeCodes = new Set<FeeCode>();
  for (const fee of fees) {
    if (
      !FEE_CODES.includes(fee.code) ||
      feeCodes.has(fee.code) ||
      !Number.isSafeInteger(fee.amount) ||
      fee.amount < 1 ||
      fee.amount > MAX_SUBTOTAL ||
      // The cash-on-delivery fee only makes sense when paying that way.
      (fee.code === "cod" && input.payment.method !== "cod")
    ) {
      return fail("invalid_fees");
    }
    feeCodes.add(fee.code);
  }
  if (wanted.size + fees.length > MAX_LINES) return fail("too_many_lines");

  return db.transaction(async (tx): Promise<CheckoutResult> => {
    // Locked in a fixed order, so two cashiers selling the same things can't wait on each
    // other crosswise. Until this transaction ends, nobody else can sell or change these.
    const byId = await loadProducts(tx, productIds, true);
    const packs = await loadPacks(tx, packIds);

    // Sent again after it was already paid (checked after the lock, so a second copy
    // arriving at the same moment waits for the first and then finds it).
    const repeat = await findByRequest(tx, input.requestId);
    if (repeat) return repeat;

    for (const line of wanted.values()) {
      const product = byId.get(line.productId);
      if (!product) return fail("product_not_found", { productId: line.productId });
      if (!product.isActive) return fail("product_inactive", { productId: line.productId });
      // A pack that was removed since the register loaded it, or that belongs to another product.
      if (line.packId && packs.get(line.packId)?.productId !== line.productId) return fail("pack_not_found", { productId: line.productId });
    }

    // A customer brings their group's special prices.
    let customer: SaleCustomer | null = null;
    if (input.customerId) {
      const row = await loadCustomer(tx, input.customerId);
      if (!row) return fail("customer_not_found");
      if (!row.isActive) return fail("customer_inactive");
      customer = row;
    }
    const groupPrices = customer ? await loadGroupPrices(tx, customer.groupId, productIds) : new Map<string, number>();
    const packGroupPrices = customer ? await loadPackGroupPrices(tx, customer.groupId, packIds) : new Map<string, number>();

    // Quantities, and then the stock: nothing can be sold that isn't on the shelf. A pack takes its
    // contents out of the product's stock, and a product's loose units and packs share that stock.
    const usedMilli = new Map<string, number>();
    for (const line of wanted.values()) {
      const product = byId.get(line.productId)!;
      const pack = line.packId ? packs.get(line.packId)! : null;
      // Packs are counted whole, and so are all products not sold by weight.
      if ((pack || !product.soldByWeight) && !Number.isInteger(line.quantity)) {
        return fail("whole_quantity_only", { productId: line.productId });
      }
      usedMilli.set(line.productId, (usedMilli.get(line.productId) ?? 0) + stockMilli(line, pack));
    }
    const shortages: Shortage[] = [];
    for (const [productId, milli] of usedMilli) {
      const product = byId.get(productId)!;
      if (milli / 1000 > product.stock) {
        shortages.push({ productId, sku: product.sku, requested: milli / 1000, available: product.stock });
      }
    }
    if (shortages.length > 0) return fail("out_of_stock", { shortages });

    const lines = [...wanted.values()].map((wantedLine) => {
      const product = byId.get(wantedLine.productId)!;
      const pack: SalePack | null = wantedLine.packId ? packs.get(wantedLine.packId)! : null;
      const special = pack ? packGroupPrices.get(pack.id) : groupPrices.get(product.id);
      const standard = pack ? pack.price : product.standardPrice;
      return {
        product,
        pack,
        quantity: wantedLine.quantity,
        free: wantedLine.free,
        unitPrice: wantedLine.free ? 0 : (special ?? standard),
        priceSource: wantedLine.free ? ("free" as const) : special === undefined ? ("standard" as const) : ("group" as const),
      };
    });

    // Delivery charges are taxed at the standard rate, together with the products.
    const feeRate = fees.length > 0 ? await loadFeeRate(tx) : null;
    if (fees.length > 0 && !feeRate) return fail("fee_tax_rate_missing");

    const calculation = calculateSale(
      [
        ...lines.map((line) => ({
          taxRateId: line.product.taxRateId,
          ratePercentage: line.product.ratePercentage,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
          free: line.free,
        })),
        ...fees.map((fee) => ({
          taxRateId: feeRate!.id,
          ratePercentage: feeRate!.ratePercentage,
          unitPrice: fee.amount,
          quantity: 1,
        })),
      ],
      input.discount,
    );
    if (!calculation.ok) return fail(calculation.error);

    let cashReceived: number | null = null;
    let changeGiven: number | null = null;
    if (input.payment.method === "cash") {
      cashReceived = input.payment.cashReceived;
      changeGiven = changeFor(calculation.total, cashReceived);
      if (changeGiven === null) return fail("cash_too_low");
    }

    // Taken last, so the numbers are not held up while the checks above run.
    const year = receiptYear(input.now ?? new Date());
    const [counter] = await tx
      .insert(receiptCounters)
      .values({ year, lastNumber: 1 })
      .onConflictDoUpdate({
        target: receiptCounters.year,
        set: { lastNumber: sql`${receiptCounters.lastNumber} + 1` },
      })
      .returning({ number: receiptCounters.lastNumber });
    const receiptNumber = formatReceiptNumber(year, counter.number);

    const [sale] = await tx
      .insert(sales)
      .values({
        receiptNumber,
        requestId: input.requestId,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? null,
        customerGroupName: customer?.groupName ?? null,
        subtotal: calculation.subtotal,
        discountType: input.discount.type,
        discountValue: input.discount.type === "none" ? 0 : input.discount.value,
        discountAmount: calculation.discountAmount,
        total: calculation.total,
        paymentMethod: input.payment.method,
        cashReceived,
        changeGiven,
        fulfillment: delivery ? "delivery" : "pickup",
        deliveryName: delivery?.recipient.name ?? null,
        deliveryPhone: delivery?.recipient.phone ?? null,
        deliveryPostalCode: delivery?.recipient.postalCode ?? null,
        deliveryAddress: delivery?.recipient.address ?? null,
        carrier: delivery?.carrier ?? null,
        deliveryStatus: delivery ? "preparing" : null,
        freeReason: anyFree ? input.free!.reason : null,
        freeNote: anyFree && input.free!.reason === "other" ? freeNote : null,
        createdBy: input.actorId,
      })
      .returning({ id: sales.id });

    await tx.insert(saleItems).values(
      lines.map((line, index) => ({
        saleId: sale.id,
        productId: line.product.id,
        sku: line.product.sku,
        nameTh: line.product.nameTh,
        nameJa: line.product.nameJa,
        quantity: line.quantity,
        packId: line.pack?.id ?? null,
        packNameTh: line.pack?.nameTh ?? null,
        packNameJa: line.pack?.nameJa ?? null,
        packContents: line.pack?.contents ?? null,
        packInKg: line.pack ? line.product.soldByWeight : null,
        // A pack is counted in packs, never weighed, even when the product is sold by weight.
        soldByWeight: line.pack ? false : line.product.soldByWeight,
        // The cost is per unit (or kg); a pack costs that times what is in it.
        unitCost: line.product.costPrice === null ? null : line.pack ? Math.round(line.product.costPrice * line.pack.contents) : line.product.costPrice,
        unitPrice: line.unitPrice,
        priceSource: line.priceSource,
        lineTotal: calculation.lineTotals[index],
        taxRateId: line.product.taxRateId,
        taxRatePercentage: line.product.ratePercentage,
        position: index + 1,
      })),
    );
    if (fees.length > 0) {
      await tx.insert(saleFees).values(
        fees.map((fee, index) => ({
          saleId: sale.id,
          code: fee.code,
          nameTh: FEE_NAMES[fee.code].th,
          nameJa: FEE_NAMES[fee.code].ja,
          amount: fee.amount,
          taxRateId: feeRate!.id,
          taxRatePercentage: feeRate!.ratePercentage,
          position: index + 1,
        })),
      );
    }
    // A sale that is entirely free has no tax lines.
    if (calculation.taxLines.length > 0) {
      await tx.insert(saleTaxLines).values(
        calculation.taxLines.map((taxLine) => ({
          saleId: sale.id,
          taxRateId: taxLine.taxRateId,
          taxRatePercentage: String(taxLine.ratePercentage),
          taxableIncl: taxLine.taxableIncl,
          taxAmount: taxLine.taxAmount,
        })),
      );
    }

    // One stock movement per product, whatever mix of loose units and packs was sold.
    for (const [productId, milli] of usedMilli) {
      const product = byId.get(productId)!;
      const taken = milli / 1000;
      const after = roundQuantity(product.stock - taken);
      await tx.update(products).set({ stockQuantity: after }).where(eq(products.id, productId));
      await tx.insert(stockMovements).values({
        productId,
        quantityChange: -taken,
        quantityAfter: after,
        reason: "sale",
        note: receiptNumber,
        createdBy: input.actorId,
      });
    }

    return {
      ok: true,
      saleId: sale.id,
      receiptNumber,
      subtotal: calculation.subtotal,
      discountAmount: calculation.discountAmount,
      total: calculation.total,
      changeGiven,
      weights:
        lines
          .filter((line) => line.product.soldByWeight && !line.pack)
          .map((line) => `${line.product.sku}:${line.quantity}`)
          .join(",") || null,
      freeLines: lines.filter((line) => line.free).length,
      packs:
        lines
          .filter((line) => line.pack)
          .map((line) => `${line.product.sku}:${line.pack!.nameJa}×${line.quantity}`)
          .join(",") || null,
      replayed: false,
    };
  });
}
