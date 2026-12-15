import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { type ReportRange, eachDay } from "./range";

// Sales by product: how many of each product were sold in a period. No cost or profit in here (that is
// the Owner's Profit report). Cancelled sales are left out. Quantities are in the product's own unit
// (pieces, or kg for a product sold by weight): a pack counts what it holds.

export const PRODUCT_SORTS = ["quantity", "revenue", "name"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];
export const parseProductSort = (value: string): ProductSort => (PRODUCT_SORTS as readonly string[]).includes(value) ? (value as ProductSort) : "quantity";

// The most rows one page shows (the CSV has them all).
export const PRODUCT_ROWS_SHOWN = 500;

export type ProductSalesRow = {
  productId: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  byWeight: boolean;
  // Everything that left the shelf in sales, in the product's unit, free items included.
  quantity: number;
  // Of which given away free.
  free: number;
  // How many packs were sold (a pack line counts its packs), and how many units went out inside sets.
  packs: number;
  inSets: number;
  // Sales (receipts) that held the product, and the line totals before any discount on the whole sale.
  orders: number;
  revenue: number;
};

export type ProductSalesReport = {
  range: ReportRange;
  sort: ProductSort;
  rows: ProductSalesRow[];
  // More products sold than are shown.
  truncated: boolean;
  revenue: number;
  // The chosen product (the report then holds only it), with its quantity each day of the period.
  selected: { sku: string; nameTh: string; nameJa: string } | null;
  days: { day: string; quantity: number; orders: number; revenue: number }[] | null;
};

type Row = Record<string, unknown>;
const rowsOf = async (query: ReturnType<typeof sql>): Promise<Row[]> => Array.from((await db.execute(query)) as unknown as Row[]);
const num = (value: unknown) => Number(value ?? 0);

const inRange = (range: ReportRange) =>
  sql`s.created_at >= (${range.from}::date)::timestamp at time zone 'Asia/Tokyo' and s.created_at < ((${range.to}::date + 1)::timestamp at time zone 'Asia/Tokyo')`;
const units = sql`i.quantity * coalesce(i.pack_contents, 1)`;

const orderBy = (sort: ProductSort) =>
  sort === "revenue" ? sql`revenue desc, quantity desc, sku` : sort === "name" ? sql`sku` : sql`quantity desc, revenue desc, sku`;

// `limit` null = every product (the CSV).
export async function loadProductSales(range: ReportRange, options: { sort?: ProductSort; productId?: string | null; limit?: number | null } = {}): Promise<ProductSalesReport> {
  const sort = options.sort ?? "quantity";
  const limit = options.limit === undefined ? PRODUCT_ROWS_SHOWN : options.limit;
  const only = options.productId ? sql`and i.product_id = ${options.productId}` : sql``;
  const found = await rowsOf(sql`
    select i.product_id as product_id, max(i.sku) as sku, max(i.name_th) as name_th, max(i.name_ja) as name_ja,
           bool_or(i.sold_by_weight or coalesce(i.pack_in_kg, false)) as by_weight,
           sum(${units})::float8 as quantity,
           coalesce(sum(${units}) filter (where i.price_source = 'free'), 0)::float8 as free,
           coalesce(sum(i.quantity) filter (where i.pack_id is not null), 0)::float8 as packs,
           coalesce(sum(${units}) filter (where i.set_id is not null), 0)::float8 as in_sets,
           count(distinct i.sale_id)::int as orders, sum(i.line_total)::int as revenue
    from sale_items i join sales s on s.id = i.sale_id
    where s.status = 'completed' and ${inRange(range)} ${only}
    group by i.product_id
    order by ${orderBy(sort)}
    ${limit === null ? sql`` : sql`limit ${limit + 1}`}`);
  const shown = limit === null ? found : found.slice(0, limit);

  const [totalRow] = await rowsOf(sql`
    select coalesce(sum(i.line_total), 0)::int as revenue
    from sale_items i join sales s on s.id = i.sale_id
    where s.status = 'completed' and ${inRange(range)} ${only}`);

  let selected: ProductSalesReport["selected"] = null;
  let days: ProductSalesReport["days"] = null;
  if (options.productId) {
    const [product] = await rowsOf(sql`select sku, name_th, name_ja from products where id = ${options.productId}`);
    if (product) selected = { sku: String(product.sku), nameTh: String(product.name_th), nameJa: String(product.name_ja) };
    const dayRows = await rowsOf(sql`
      select (s.created_at at time zone 'Asia/Tokyo')::date::text as day, sum(${units})::float8 as quantity,
             count(distinct i.sale_id)::int as orders, sum(i.line_total)::int as revenue
      from sale_items i join sales s on s.id = i.sale_id
      where s.status = 'completed' and i.product_id = ${options.productId} and ${inRange(range)}
      group by 1`);
    const byDay = new Map(dayRows.map((row) => [String(row.day), row]));
    days = eachDay(range).map((day) => ({ day, quantity: num(byDay.get(day)?.quantity), orders: num(byDay.get(day)?.orders), revenue: num(byDay.get(day)?.revenue) }));
  }

  return {
    range,
    sort,
    rows: shown.map((row) => ({
      productId: String(row.product_id),
      sku: String(row.sku),
      nameTh: String(row.name_th),
      nameJa: String(row.name_ja),
      byWeight: Boolean(row.by_weight),
      quantity: num(row.quantity),
      free: num(row.free),
      packs: num(row.packs),
      inSets: num(row.in_sets),
      orders: num(row.orders),
      revenue: num(row.revenue),
    })),
    truncated: limit !== null && found.length > limit,
    revenue: num(totalRow.revenue),
    selected,
    days: selected ? days : null,
  };
}
