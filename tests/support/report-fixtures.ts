import { calculateSale } from "@/server/sales/calc";
import { rows, run } from "./db-helpers";
import { addProduct, addUser, taxRateId } from "./fixtures";

// Sales written straight into the tables with chosen times, states and costs, so the reports
// can be checked against numbers worked out by hand. Tax lines come from the real tax rules.
export type SeedItem = { sku: string; quantity: number; unitPrice: number; rate: 8 | 10; cost?: number | null; weight?: boolean };
export type SeedSale = {
  at: string;
  items: SeedItem[];
  fees?: number[]; // delivery charges, at 10%
  // A discount per tax rate (8% and 10% are separate boxes at the register).
  // An older sale: one discount (yen) on the whole receipt, with no per-rate rows.
  legacyDiscount?: number;
  discount?: { rate: 8 | 10; type: "amount" | "percent"; value: number }[];
  payment?: "cash" | "bank_transfer" | "cod";
  delivery?: boolean;
  status?: "completed" | "cancelled";
};

let counter = 0;
const productIds = new Map<string, string>();

export async function seedUser() {
  return (await addUser({ role: "staff" })).id;
}

export async function addSeedSale(userId: string, seed: SeedSale): Promise<string> {
  counter += 1;
  const lines = seed.items.map((item) => ({ ...item, amount: Math.round(item.unitPrice * item.quantity) }));
  const feeAmounts = seed.fees ?? [];
  const calc = calculateSale(
    [
      ...lines.map((line) => ({ taxRateId: String(line.rate), ratePercentage: line.rate, unitPrice: line.unitPrice, quantity: line.quantity })),
      ...feeAmounts.map((amount) => ({ taxRateId: "10", ratePercentage: 10, unitPrice: amount, quantity: 1, noDiscount: true })),
    ],
    seed.discount ? { type: "rates", rates: seed.discount } : { type: "none" },
  );
  if (!calc.ok) throw new Error(`bad seed sale: ${calc.error}`);
  const discountAmount = seed.legacyDiscount ?? calc.discountAmount;
  const total = calc.subtotal - discountAmount;

  const payment = seed.payment ?? (seed.delivery ? "bank_transfer" : "cash");
  const status = seed.status ?? "completed";
  const [sale] = await rows<{ id: string }>(
    `insert into sales (receipt_number, status, subtotal, discount_type, discount_value, discount_amount, total, payment_method, cash_received, change_given,
        fulfillment, delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, delivery_status, created_by, created_at,
        cancelled_at, cancelled_by, cancel_reason)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) returning id`,
    [
      `2026-${String(counter).padStart(6, "0")}`, status, calc.subtotal, discountAmount > 0 ? "amount" : "none", discountAmount, discountAmount, total, payment,
      payment === "cash" ? total : null, payment === "cash" ? 0 : null,
      seed.delivery ? "delivery" : "pickup",
      seed.delivery ? "N" : null, seed.delivery ? "0436231542" : null, seed.delivery ? "290-0051" : null, seed.delivery ? "Chiba" : null,
      seed.delivery ? "yamato" : null, seed.delivery ? "preparing" : null,
      userId, seed.at,
      status === "cancelled" ? seed.at : null, status === "cancelled" ? userId : null, status === "cancelled" ? "test" : null,
    ],
  );

  let position = 0;
  for (const line of lines) {
    if (!productIds.has(line.sku) || (await rows("select 1 from products where id = $1", [productIds.get(line.sku)])).length === 0) {
      productIds.set(line.sku, await addProduct({ sku: line.sku, price: line.unitPrice, stock: 1000, taxPercentage: line.rate, soldByWeight: line.weight ?? false }));
    }
    position += 1;
    await run(
      `insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, sold_by_weight, unit_cost, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'standard',$10,$11,$12,$13)`,
      [sale.id, productIds.get(line.sku), line.sku, `TH ${line.sku}`, `JA ${line.sku}`, line.quantity, line.weight ?? false, line.cost ?? null, line.unitPrice, line.amount, await taxRateId(line.rate), line.rate, position],
    );
  }
  for (const [index, amount] of feeAmounts.entries()) {
    await run(
      `insert into sale_fees (sale_id, code, name_th, name_ja, amount, tax_rate_id, tax_rate_percentage, position)
       values ($1,$2,'fee','fee',$3,$4,10,$5)`,
      [sale.id, ["shipping", "cool", "cod"][index], amount, await taxRateId(10), position + index + 1],
    );
  }
  for (const entry of calc.discounts) {
    await run(
      `insert into sale_discounts (sale_id, tax_rate_id, tax_rate_percentage, type, value, amount) values ($1,$2,$3,$4,$5,$6)`,
      [sale.id, await taxRateId(entry.rate), entry.rate, entry.type, entry.value, entry.amount],
    );
  }
  for (const line of calc.taxLines) {
    await run(
      `insert into sale_tax_lines (sale_id, tax_rate_id, tax_rate_percentage, taxable_incl, tax_amount) values ($1,$2,$3,$4,$5)`,
      [sale.id, await taxRateId(line.ratePercentage), line.ratePercentage, line.taxableIncl, line.taxAmount],
    );
  }
  return sale.id;
}

export const resetSeedCache = () => productIds.clear();
