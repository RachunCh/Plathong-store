import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { ReportRange } from "./range";

// What was given "for the manufacturer" in a period: the free lines of the sales whose free reason is "manufacturer",
// per product and per order. Quantities are in the product's own unit (pieces, or kg for a product sold by weight; a pack
// counts what it holds). Cancelled sales are left out. No cost or profit in here (see the Profit report for that).

export type ManufacturerProduct = {
  productId: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  byWeight: boolean;
  quantity: number;
  // In how many orders it was given.
  orders: number;
};

export type ManufacturerOrder = {
  saleId: string;
  receiptNumber: string;
  // ISO time of the sale.
  at: string;
  note: string | null;
  // What was given in it: "SKU x quantity" for each free line.
  items: { sku: string; nameTh: string; nameJa: string; quantity: number; byWeight: boolean }[];
};

export type ManufacturerReport = {
  range: ReportRange;
  // How many orders were made this way, and how many different products went out in them.
  orderCount: number;
  productCount: number;
  products: ManufacturerProduct[];
  orders: ManufacturerOrder[];
};

type Row = Record<string, unknown>;
const rowsOf = async (query: ReturnType<typeof sql>): Promise<Row[]> => Array.from((await db.execute(query)) as unknown as Row[]);
const num = (value: unknown) => Number(value ?? 0);

export async function loadManufacturerReport(range: ReportRange): Promise<ManufacturerReport> {
  const where = sql`s.status = 'completed' and s.free_reason = 'manufacturer' and i.price_source = 'free'
    and s.created_at >= (${range.from}::date)::timestamp at time zone 'Asia/Tokyo'
    and s.created_at < ((${range.to}::date + 1)::timestamp at time zone 'Asia/Tokyo')`;
  const units = sql`i.quantity * coalesce(i.pack_contents, 1)`;

  const productRows = await rowsOf(sql`
    select i.product_id as product_id, max(i.sku) as sku, max(i.name_th) as name_th, max(i.name_ja) as name_ja,
           bool_or(i.sold_by_weight or coalesce(i.pack_in_kg, false)) as by_weight,
           sum(${units})::float8 as quantity, count(distinct i.sale_id)::int as orders
    from sale_items i join sales s on s.id = i.sale_id
    where ${where}
    group by i.product_id
    order by quantity desc, sku`);

  const itemRows = await rowsOf(sql`
    select s.id as sale_id, s.receipt_number, s.created_at, s.free_note, i.sku, i.name_th, i.name_ja,
           (${units})::float8 as quantity, (i.sold_by_weight or coalesce(i.pack_in_kg, false)) as by_weight
    from sale_items i join sales s on s.id = i.sale_id
    where ${where}
    order by s.created_at desc, s.id, i.position`);

  const orders = new Map<string, ManufacturerOrder>();
  for (const row of itemRows) {
    const id = String(row.sale_id);
    const order = orders.get(id) ?? {
      saleId: id,
      receiptNumber: String(row.receipt_number),
      at: new Date(String(row.created_at)).toISOString(),
      note: row.free_note === null ? null : String(row.free_note),
      items: [],
    };
    order.items.push({ sku: String(row.sku), nameTh: String(row.name_th), nameJa: String(row.name_ja), quantity: num(row.quantity), byWeight: Boolean(row.by_weight) });
    orders.set(id, order);
  }

  return {
    range,
    orderCount: orders.size,
    productCount: productRows.length,
    products: productRows.map((row) => ({
      productId: String(row.product_id),
      sku: String(row.sku),
      nameTh: String(row.name_th),
      nameJa: String(row.name_ja),
      byWeight: Boolean(row.by_weight),
      quantity: num(row.quantity),
      orders: num(row.orders),
    })),
    orders: [...orders.values()],
  };
}
