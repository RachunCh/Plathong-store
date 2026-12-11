import "server-only";

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, receiptCounters, saleFees, saleItems, saleTaxLines, sales, stockMovements } from "@/db/schema";
import { type SaleCustomer, loadCustomer, loadFeeRate, loadGroupPrices, loadProducts } from "./cart";
import { roundQuantity } from "@/server/stock/schema";
import { type CalcError, type Discount, MAX_LINES, MAX_SUBTOTAL, calculateSale, changeFor, toMilli } from "./calc";
import { CARRIERS, type Carrier, FEE_CODES, FEE_NAMES, type FeeCode, type Recipient, cleanRecipient } from "./delivery";

export type CheckoutInput = {
  // One id per attempt to pay (see `sales.requestId`).
  requestId: string;
  // What the customer is buying. There are no prices here on purpose: the server
  // looks every price up itself.
  lines: { productId: string; quantity: number }[];
  customerId: string | null;
  discount: Discount;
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
  | "customer_not_found"
  | "customer_inactive"
  | "whole_quantity_only"
  | "out_of_stock"
  | "cash_too_low"
  | "invalid_delivery"
  | "invalid_fees"
  | "cod_requires_delivery"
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
        replayed: true,
      }
    : null;
}

// Makes a sale in one transaction: every price is looked up here, the products are locked
// and their stock checked, the stock is taken off, and the sale, its lines, its tax lines
// and the stock history are saved together. If anything is wrong nothing at all is saved.
export async function checkout(input: CheckoutInput): Promise<CheckoutResult> {
  // The same product on two lines is one line.
  // Each quantity is checked as typed (before adding), so a value with too many decimals
  // can't be quietly rounded into a valid one.
  const milli = new Map<string, number>();
  for (const line of input.lines) {
    const thousandths = toMilli(line.quantity);
    if (thousandths === null || thousandths < 1) return fail("invalid_quantity", { productId: line.productId });
    milli.set(line.productId, (milli.get(line.productId) ?? 0) + thousandths);
  }
  const wanted = new Map([...milli].map(([productId, thousandths]) => [productId, thousandths / 1000]));
  if (wanted.size === 0) return fail("empty_cart");
  if (wanted.size > MAX_LINES) return fail("too_many_lines");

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
    const byId = await loadProducts(tx, [...wanted.keys()], true);

    // Sent again after it was already paid (checked after the lock, so a second copy
    // arriving at the same moment waits for the first and then finds it).
    const repeat = await findByRequest(tx, input.requestId);
    if (repeat) return repeat;

    for (const productId of wanted.keys()) {
      const product = byId.get(productId);
      if (!product) return fail("product_not_found", { productId });
      if (!product.isActive) return fail("product_inactive", { productId });
    }

    // A customer brings their group's special prices.
    let customer: SaleCustomer | null = null;
    if (input.customerId) {
      const row = await loadCustomer(tx, input.customerId);
      if (!row) return fail("customer_not_found");
      if (!row.isActive) return fail("customer_inactive");
      customer = row;
    }
    const groupPrices = customer
      ? await loadGroupPrices(tx, customer.groupId, [...wanted.keys()])
      : new Map<string, number>();

    // Quantities, and then the stock: nothing can be sold that isn't on the shelf.
    const shortages: Shortage[] = [];
    for (const [productId, quantity] of wanted) {
      const product = byId.get(productId)!;
      if (quantity <= 0 || toMilli(quantity) === null) return fail("invalid_quantity", { productId });
      if (!product.soldByWeight && !Number.isInteger(quantity)) {
        return fail("whole_quantity_only", { productId });
      }
      if (quantity > product.stock) {
        shortages.push({ productId, sku: product.sku, requested: quantity, available: product.stock });
      }
    }
    if (shortages.length > 0) return fail("out_of_stock", { shortages });

    const lines = [...wanted].map(([productId, quantity]) => {
      const product = byId.get(productId)!;
      const special = groupPrices.get(productId);
      return {
        product,
        quantity,
        unitPrice: special ?? product.standardPrice,
        priceSource: special === undefined ? ("standard" as const) : ("group" as const),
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
        soldByWeight: line.product.soldByWeight,
        unitCost: line.product.costPrice,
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
    await tx.insert(saleTaxLines).values(
      calculation.taxLines.map((taxLine) => ({
        saleId: sale.id,
        taxRateId: taxLine.taxRateId,
        taxRatePercentage: String(taxLine.ratePercentage),
        taxableIncl: taxLine.taxableIncl,
        taxAmount: taxLine.taxAmount,
      })),
    );

    for (const line of lines) {
      const after = roundQuantity(line.product.stock - line.quantity);
      await tx.update(products).set({ stockQuantity: after }).where(eq(products.id, line.product.id));
      await tx.insert(stockMovements).values({
        productId: line.product.id,
        quantityChange: -line.quantity,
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
          .filter((line) => line.product.soldByWeight)
          .map((line) => `${line.product.sku}:${line.quantity}`)
          .join(",") || null,
      replayed: false,
    };
  });
}
