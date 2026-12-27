import "server-only";

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, receiptCounters, saleDiscounts, saleFees, saleParcels, saleItems, saleTaxLines, sales, stockMovements } from "@/db/schema";
import { type SaleCustomer, type SalePack, loadCustomer, loadFeeRate, loadGroupPrices, loadPackGroupPrices, loadPacks, loadPacksByProduct, loadProducts } from "./cart";
import { bundleSplit } from "./bundles";
import { FREE_REASONS, type FreeReason } from "./free";
import { type LineRequest, mergeLines, stockMilli } from "./lines";
import { type MergedSet, type SetRequest, loadSets, mergeSets } from "./sets";
import { roundQuantity } from "@/server/stock/schema";
import { type CalcError, type Discount, MAX_LINES, discountRates, MAX_QUANTITY, MAX_SUBTOTAL, calculateSale, changeFor } from "./calc";
import { CARRIERS, type Carrier, FEE_CODES, FEE_NAMES, type FeeCode, MAX_PARCELS, PARCEL_KINDS, type Parcel, type ParcelInput, type Recipient, cleanRecipient, parcelHasExtraFee } from "./delivery";

export type CheckoutInput = {
  // One id per attempt to pay (see `sales.requestId`).
  requestId: string;
  // What the customer is buying: a product, optionally one of its packs, and how many. There are no
  // prices here on purpose: the server looks every price up itself.
  lines: LineRequest[];
  // The sets bought (a set and how many of it); each is worked out into its products at the set's prices.
  sets?: SetRequest[];
  customerId: string | null;
  discount: Discount;
  // Why a discount was given. Required when there is a discount.
  discountNote?: string;
  // A note for the customer, printed on the A4 delivery note. Optional.
  printNote?: string;
  // Why the free lines (the ones with `free: true`) are given away. A reason AND a note are required when there is one.
  free?: FreeReason | null;
  // Store pickup (the default), or home delivery to someone, by a carrier.
  fulfillment?: { type: "pickup" } | { type: "delivery"; recipient: Recipient; carrier: Carrier };
  // Delivery charges, tax-included yen each, at the standard 10% rate. Delivery only.
  fees?: { code: FeeCode; amount: number }[];
  // The parcels of a home delivery (the register uses these for the shipping and cool charges). Delivery only.
  parcels?: ParcelInput[];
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
  | "set_not_found"
  | "set_inactive"
  | "set_unavailable"
  | "customer_not_found"
  | "customer_inactive"
  | "whole_quantity_only"
  | "out_of_stock"
  | "cash_too_low"
  | "invalid_delivery"
  | "invalid_fees"
  | "invalid_parcels"
  | "cod_requires_delivery"
  | "free_reason_required"
  | "discount_reason_required"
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
      // The sets sold, "name×count" (for the audit log).
      sets: string | null;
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

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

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
        sets: null,
        replayed: true,
      }
    : null;
}

// What the register (or the order editor) sends, checked before anything is read or locked.
export type PrepareInput = {
  lines: LineRequest[];
  // The discount and why it was given: a discount needs a note.
  discount?: Discount;
  discountNote?: string;
  sets?: SetRequest[];
  free?: FreeReason | null;
  fees?: { code: FeeCode; amount: number }[];
  parcels?: ParcelInput[];
  fulfillment?: CheckoutInput["fulfillment"];
  paymentMethod: "cash" | "bank_transfer" | "cod";
};

export type Prepared = {
  wanted: Map<string, { key: string; productId: string; packId: string | null; free: boolean; milli: number; valid: boolean; quantity: number }>;
  productIds: string[];
  packIds: string[];
  sets: MergedSet[];
  fees: { code: FeeCode; amount: number }[];
  parcels: Parcel[];
  delivery: { recipient: Recipient; carrier: Carrier } | null;
  anyFree: boolean;
  freeNote: string;
  discountNote: string;
};

type Refusal = { ok: false; result: CheckoutResult };
const refuse = (error: CheckoutError, extra: { shortages?: Shortage[]; productId?: string } = {}): Refusal => ({ ok: false, result: fail(error, extra) });

export function prepareRequest(input: PrepareInput): Refusal | { ok: true; prepared: Prepared } {
  // The same product (and pack) on two lines is one line. Each quantity is checked as typed (before
  // adding), so a value with too many decimals can't be quietly rounded into a valid one.
  const merged = mergeLines(input.lines);
  for (const line of merged) if (!line.valid) return refuse("invalid_quantity", { productId: line.productId });
  const wanted = new Map(merged.map((line) => [line.key, { ...line, quantity: line.milli / 1000 }]));
  const sets = mergeSets(input.sets ?? []);
  for (const set of sets) if (!set.valid) return refuse("invalid_quantity");
  if (wanted.size === 0 && sets.length === 0) return refuse("empty_cart");
  if (wanted.size + sets.length > MAX_LINES) return refuse("too_many_lines");
  // Free lines need a reason (gift, for the manufacturer, or other with a note).
  const anyFree = merged.some((line) => line.free);
  const freeNote = input.free?.note.trim() ?? "";
  if (anyFree && (!input.free || !FREE_REASONS.includes(input.free.reason) || freeNote === "")) {
    return refuse("free_reason_required");
  }
  // A discount needs a reason too.
  const discountNote = input.discountNote?.trim() ?? "";
  if (discountRates(input.discount ?? { type: "none" }).length > 0 && discountNote === "") return refuse("discount_reason_required");
  const productIds = [...new Set(merged.map((line) => line.productId))];
  const packIds = [...new Set(merged.flatMap((line) => (line.packId ? [line.packId] : [])))];

  // Delivery rules, checked before anything is read or locked.
  const fees = input.fees ?? [];
  let delivery: { recipient: Recipient; carrier: Carrier } | null = null;
  if (input.fulfillment?.type === "delivery") {
    const recipient = cleanRecipient(input.fulfillment.recipient);
    if (!recipient || !CARRIERS.includes(input.fulfillment.carrier)) return refuse("invalid_delivery");
    delivery = { recipient, carrier: input.fulfillment.carrier };
  } else {
    if (fees.length > 0) return refuse("invalid_fees");
    if (input.paymentMethod === "cod") return refuse("cod_requires_delivery");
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
      (fee.code === "cod" && input.paymentMethod !== "cod")
    ) {
      return refuse("invalid_fees");
    }
    feeCodes.add(fee.code);
  }
  // Parcels: only on a home delivery, at most 20, each with a delivery fee and (cool, freeze) an additional fee.
  const parcels = input.parcels ?? [];
  if (parcels.length > 0 && !delivery) return refuse("invalid_parcels");
  if (parcels.length > MAX_PARCELS) return refuse("invalid_parcels");
  for (const parcel of parcels) {
    const fee = (value: number | null) => value !== null && Number.isSafeInteger(value) && value >= 1 && value <= MAX_SUBTOTAL;
    if (!PARCEL_KINDS.includes(parcel.kind) || !fee(parcel.deliveryFee)) return refuse("invalid_parcels");
    const extra = parcel.extraFee ?? null;
    if (parcelHasExtraFee(parcel.kind) ? !fee(extra) : extra !== null) return refuse("invalid_parcels");
  }
  // Each parcel is two charges in the sale (its delivery fee and its additional fee).
  if (wanted.size + sets.length + fees.length + parcels.length * 2 > MAX_LINES) return refuse("too_many_lines");
  return { ok: true, prepared: { wanted, productIds, packIds, sets, fees, parcels: parcels.map((parcel) => ({ kind: parcel.kind, deliveryFee: parcel.deliveryFee, extraFee: parcelHasExtraFee(parcel.kind) ? (parcel.extraFee ?? null) : null })), delivery, anyFree, freeNote, discountNote } };
}

// Looks up every price and checks everything in the transaction: the products are locked, the
// customer's group prices are used, the stock is checked (`giveBack` is stock that is being put back
// by the same transaction, as when an order is edited) and the sale is worked out.
export async function priceSale(
  tx: Tx,
  prepared: Prepared,
  options: { customerId: string | null; discount: Discount; giveBack?: Map<string, number>; afterLock?: () => Promise<CheckoutResult | null> },
) {
  const { wanted, productIds, packIds, fees, parcels, anyFree, freeNote } = prepared;
  const input = { customerId: options.customerId, discount: options.discount };
// The sets come first: the products inside them are locked together with the others.
const setsById = await loadSets(tx, prepared.sets.map((set) => set.setId));
const setProductIds = [...new Set([...setsById.values()].flatMap((set) => set.items.map((item) => item.productId)))];
// Locked in a fixed order, so two cashiers selling the same things can't wait on each
// other crosswise. Until this transaction ends, nobody else can sell or change these.
const byId = await loadProducts(tx, [...new Set([...productIds, ...setProductIds])], true);
const packs = await loadPacks(tx, packIds);

// Checked after the lock, so a second copy of a request arriving at the same moment waits for the
// first and then finds it.
const early = options.afterLock ? await options.afterLock() : null;
if (early) return { ok: false as const, result: early };

  for (const line of wanted.values()) {
    const product = byId.get(line.productId);
    if (!product) return refuse("product_not_found", { productId: line.productId });
    if (!product.isActive) return refuse("product_inactive", { productId: line.productId });
    // A pack that was removed since the register loaded it, or that belongs to another product.
    if (line.packId && packs.get(line.packId)?.productId !== line.productId) return refuse("pack_not_found", { productId: line.productId });
  }

  // A set must exist, be on, and hold only products that can still be sold by the piece.
  for (const set of prepared.sets) {
    const found = setsById.get(set.setId);
    if (!found) return refuse("set_not_found");
    if (!found.isActive) return refuse("set_inactive");
    if (found.items.length === 0 || found.items.some((item) => { const product = byId.get(item.productId); return !product || !product.isActive || product.soldByWeight; })) {
      return refuse("set_unavailable");
    }
    // One line of the sale per product must stay within the largest quantity.
    if (found.items.some((item) => item.quantity * set.count > MAX_QUANTITY)) return refuse("invalid_quantity");
  }

  // A customer brings their group's special prices.
  let customer: SaleCustomer | null = null;
  if (input.customerId) {
    const row = await loadCustomer(tx, input.customerId);
    if (!row) return refuse("customer_not_found");
    if (!row.isActive) return refuse("customer_inactive");
    customer = row;
  }
  const groupPrices = customer ? await loadGroupPrices(tx, customer.groupId, productIds) : new Map<string, number>();
  // The packs of the products bought loose: pieces that make up a whole pack are charged at the pack price.
  const productPackOf = await loadPacksByProduct(tx, productIds);
  const allPackIds = [...new Set([...packIds, ...[...productPackOf.values()].map((pack) => pack.id)])];
  const packGroupPrices = customer ? await loadPackGroupPrices(tx, customer.groupId, allPackIds) : new Map<string, number>();

  // Quantities, and then the stock: nothing can be sold that isn't on the shelf. A pack takes its
  // contents out of the product's stock, and a product's loose units and packs share that stock.
  const usedMilli = new Map<string, number>();
  for (const line of wanted.values()) {
    const product = byId.get(line.productId)!;
    const pack = line.packId ? packs.get(line.packId)! : null;
    // Packs are counted whole, and so are all products not sold by weight.
    if ((pack || !product.soldByWeight) && !Number.isInteger(line.quantity)) {
      return refuse("whole_quantity_only", { productId: line.productId });
    }
    usedMilli.set(line.productId, (usedMilli.get(line.productId) ?? 0) + stockMilli(line, pack));
  }
  // What the sets take out of the stock: what one set holds, times how many sets.
  for (const set of prepared.sets) {
    for (const item of setsById.get(set.setId)!.items) {
      usedMilli.set(item.productId, (usedMilli.get(item.productId) ?? 0) + item.quantity * set.count * 1000);
    }
  }
  const shortages: Shortage[] = [];
  for (const [productId, milli] of usedMilli) {
    const product = byId.get(productId)!;
    const available = roundQuantity(product.stock + (options.giveBack?.get(productId) ?? 0));
    if (milli / 1000 > available) {
      shortages.push({ productId, sku: product.sku, requested: milli / 1000, available });
    }
  }
  if (shortages.length > 0) return refuse("out_of_stock", { shortages });

  type PricedLine = {
    product: (typeof byId extends Map<string, infer P> ? P : never);
    pack: SalePack | null;
    quantity: number;
    free: boolean;
    unitPrice: number;
    priceSource: "standard" | "group" | "free" | "set";
    // Set when the line comes from a set: the set as it is now, and how many sets were bought.
    set?: { id: string; nameTh: string; nameJa: string; count: number };
  };
  const expanded: PricedLine[] = [];
  for (const wantedLine of wanted.values()) {
    const product = byId.get(wantedLine.productId)!;
    const pack: SalePack | null = wantedLine.packId ? packs.get(wantedLine.packId)! : null;
    const special = pack ? packGroupPrices.get(pack.id) : groupPrices.get(product.id);
    const standard = pack ? pack.price : product.standardPrice;
    const unitPrice = wantedLine.free ? 0 : (special ?? standard);
    const priceSource = wantedLine.free ? ("free" as const) : special === undefined ? ("standard" as const) : ("group" as const);
    const line: PricedLine = { product, pack, quantity: wantedLine.quantity, free: wantedLine.free, unitPrice, priceSource };

    // Loose pieces of a product with a pack: every whole pack's worth is charged at the pack price.
    const offer = !wantedLine.free && !pack && !product.soldByWeight ? productPackOf.get(product.id) : undefined;
    const specialPack = offer ? packGroupPrices.get(offer.id) : undefined;
    const split = offer ? bundleSplit(wantedLine.quantity, unitPrice, { contents: offer.contents, price: specialPack ?? offer.price }) : null;
    if (!split || !offer) {
      expanded.push(line);
      continue;
    }
    expanded.push({ product, pack: offer, quantity: split.packs, free: false, unitPrice: specialPack ?? offer.price, priceSource: specialPack === undefined ? "standard" : "group" });
    if (split.rest > 0) expanded.push({ ...line, quantity: split.rest });
  }
  // The products of each set, at the set's price for each.
  for (const set of prepared.sets) {
    const found = setsById.get(set.setId)!;
    for (const item of found.items) {
      expanded.push({
        product: byId.get(item.productId)!,
        pack: null,
        quantity: item.quantity * set.count,
        free: false,
        unitPrice: item.price,
        priceSource: "set",
        set: { id: found.id, nameTh: found.nameTh, nameJa: found.nameJa, count: set.count },
      });
    }
  }
  if (expanded.length + fees.length + parcels.length * 2 > MAX_LINES) return refuse("too_many_lines");
  // A product's pack bought as a pack and by the piece is one line of the sale (a set's line is its own).
  const merged = new Map<string, PricedLine>();
  for (const line of expanded) {
    const key = `${line.product.id}|${line.pack?.id ?? ""}|${line.free}|${line.set?.id ?? ""}`;
    const existing = merged.get(key);
    if (existing) existing.quantity += line.quantity;
    else merged.set(key, { ...line });
  }
  const lines = [...merged.values()];

  // Delivery charges are taxed at the standard rate, together with the products.
  const feeRate = fees.length > 0 || parcels.length > 0 ? await loadFeeRate(tx) : null;
  if ((fees.length > 0 || parcels.length > 0) && !feeRate) return refuse("fee_tax_rate_missing");

  const calculation = calculateSale(
    [
      ...lines.map((line) => ({
        taxRateId: line.product.taxRateId,
        ratePercentage: line.product.ratePercentage,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        free: line.free,
      })),
      // The parcels' charges: each parcel's delivery fee, then its additional fee.
      ...parcels.flatMap((parcel) =>
        [parcel.deliveryFee, ...(parcel.extraFee === null ? [] : [parcel.extraFee])].map((amount) => ({
          taxRateId: feeRate!.id,
          ratePercentage: feeRate!.ratePercentage,
          unitPrice: amount,
          quantity: 1,
        })),
      ),
      ...fees.map((fee) => ({
        taxRateId: feeRate!.id,
        ratePercentage: feeRate!.ratePercentage,
        unitPrice: fee.amount,
        quantity: 1,
      })),
    ],
    input.discount,
  );
  if (!calculation.ok) return refuse(calculation.error);
  return { ok: true as const, byId, customer, usedMilli, lines, feeRate, calculation, anyFree, freeNote, discountNote: prepared.discountNote };
}

// Writes the lines, the delivery charges and the tax lines of a sale (used when it is made and when an
// order's items are edited, so the two can never differ).
export async function writeSaleLines(
  tx: Tx,
  saleId: string,
  priced: Pick<Awaited<ReturnType<typeof priceSale>> & { ok: true }, "lines" | "feeRate" | "calculation"> & { fees: { code: FeeCode; amount: number }[]; parcels: Parcel[] },
): Promise<void> {
  const { lines, fees, parcels, feeRate, calculation } = priced;
  await tx.insert(saleItems).values(
    lines.map((line, index) => ({
      saleId: saleId,
      productId: line.product.id,
      sku: line.product.sku,
      nameTh: line.product.nameTh,
      nameJa: line.product.nameJa,
      quantity: line.quantity,
      packId: line.pack?.id ?? null,
      packNameTh: line.pack?.nameTh ?? null,
      packNameJa: line.pack?.nameJa ?? null,
      packContents: line.pack?.contents ?? null,
      setId: line.set?.id ?? null,
      setNameTh: line.set?.nameTh ?? null,
      setNameJa: line.set?.nameJa ?? null,
      setCount: line.set?.count ?? null,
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
  if (parcels.length > 0) {
    await tx.insert(saleParcels).values(
      parcels.map((parcel, index) => ({ saleId: saleId, position: index + 1, kind: parcel.kind, deliveryFee: parcel.deliveryFee, extraFee: parcel.extraFee })),
    );
  }
  if (fees.length > 0) {
    await tx.insert(saleFees).values(
      fees.map((fee, index) => ({
        saleId: saleId,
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
  if (calculation.discounts.length > 0) {
    await tx.insert(saleDiscounts).values(
      calculation.discounts.map((entry) => ({
        saleId: saleId,
        taxRateId: entry.taxRateId,
        taxRatePercentage: String(entry.rate),
        type: entry.type,
        value: entry.value,
        amount: entry.amount,
      })),
    );
  }
  // A sale that is entirely free has no tax lines.
  if (calculation.taxLines.length > 0) {
    await tx.insert(saleTaxLines).values(
      calculation.taxLines.map((taxLine) => ({
        saleId: saleId,
        taxRateId: taxLine.taxRateId,
        taxRatePercentage: String(taxLine.ratePercentage),
        taxableIncl: taxLine.taxableIncl,
        taxAmount: taxLine.taxAmount,
      })),
    );
  }
}

// Makes a sale in one transaction: every price is looked up here, the products are locked
// and their stock checked, the stock is taken off, and the sale, its lines, its tax lines
// and the stock history are saved together. If anything is wrong nothing at all is saved.
export async function checkout(input: CheckoutInput): Promise<CheckoutResult> {
  const checked = prepareRequest({ lines: input.lines, sets: input.sets, discount: input.discount, discountNote: input.discountNote, free: input.free, fees: input.fees, parcels: input.parcels, fulfillment: input.fulfillment, paymentMethod: input.payment.method });
  if (!checked.ok) return checked.result;
  const { prepared } = checked;
  const { delivery, fees, parcels, anyFree, freeNote, discountNote } = prepared;

  return db.transaction(async (tx): Promise<CheckoutResult> => {
    const priced = await priceSale(tx, prepared, {
      customerId: input.customerId,
      discount: input.discount,
      // Sent again after it was already paid: nothing new is made.
      afterLock: () => findByRequest(tx, input.requestId),
    });
    if (!priced.ok) return priced.result;
    const { byId, customer, usedMilli, lines, feeRate, calculation } = priced;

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
        // The discount itself is in sale_discounts, per tax rate; here its total in yen.
        discountType: calculation.discountAmount > 0 ? "amount" : "none",
        discountValue: calculation.discountAmount,
        discountAmount: calculation.discountAmount,
        discountNote: calculation.discounts.length > 0 ? discountNote : null,
        printNote: input.printNote?.trim() || null,
        total: calculation.total,
        paymentMethod: input.payment.method,
        cashReceived,
        changeGiven,
        fulfillment: delivery ? "delivery" : "pickup",
        deliveryName: delivery?.recipient.name ?? null,
        deliveryPhone: delivery?.recipient.phone || null,
        deliveryPostalCode: delivery?.recipient.postalCode ?? null,
        deliveryAddress: delivery?.recipient.address ?? null,
        carrier: delivery?.carrier ?? null,
        deliveryStatus: delivery ? "preparing" : null,
        freeReason: anyFree ? input.free!.reason : null,
        freeNote: anyFree ? freeNote : null,
        createdBy: input.actorId,
      })
      .returning({ id: sales.id });

    await writeSaleLines(tx, sale.id, { lines, fees, parcels, feeRate, calculation });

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
      sets:
        [...new Map(lines.flatMap((line) => (line.set ? [[line.set.id, `${line.set.nameJa}×${line.set.count}`] as const] : []))).values()].join(",") || null,
      packs:
        lines
          .filter((line) => line.pack)
          .map((line) => `${line.product.sku}:${line.pack!.nameJa}×${line.quantity}`)
          .join(",") || null,
      replayed: false,
    };
  });
}
