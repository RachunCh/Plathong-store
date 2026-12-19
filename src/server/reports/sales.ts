import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { type ReportRange, eachDay } from "./range";

// The Sales report: what was sold in a period. No cost or profit anywhere in here (that is the
// Owner's separate Profit report). Cancelled sales are left out of every figure and only counted.

export type SalesReport = {
  range: ReportRange;
  summary: {
    sales: number;
    total: number;
    discount: number;
    tax: number;
    beforeTax: number;
    deliveryCharges: number;
    average: number;
    cancelled: number;
    cancelledTotal: number;
  };
  days: { day: string; sales: number; total: number; discount: number; byPayment: Record<string, number>; taxByRate: Record<string, number> }[];
  payments: { method: string; sales: number; total: number }[];
  fulfillments: { kind: string; sales: number; total: number }[];
  taxRates: { rate: number; taxableIncl: number; tax: number; beforeTax: number }[];
  products: { sku: string; nameTh: string; nameJa: string; quantity: number; byWeight: boolean; revenue: number }[];
};

type Row = Record<string, unknown>;
const rowsOf = async (query: ReturnType<typeof sql>): Promise<Row[]> => Array.from((await db.execute(query)) as unknown as Row[]);
const num = (value: unknown) => Number(value ?? 0);

// The period as timestamps: from the start of the first day to the end of the last, Japan time.
const inRange = (range: ReportRange) =>
  sql`s.created_at >= (${range.from}::date)::timestamp at time zone 'Asia/Tokyo' and s.created_at < ((${range.to}::date + 1)::timestamp at time zone 'Asia/Tokyo')`;
const dayOf = sql`(s.created_at at time zone 'Asia/Tokyo')::date`;

export async function loadSalesReport(range: ReportRange, topProducts = 10): Promise<SalesReport> {
  const [summaryRow] = await rowsOf(sql`
    select
      count(*) filter (where s.status = 'completed')::int as sales,
      coalesce(sum(s.total) filter (where s.status = 'completed'), 0)::int as total,
      coalesce(sum(s.discount_amount) filter (where s.status = 'completed'), 0)::int as discount,
      count(*) filter (where s.status = 'cancelled')::int as cancelled,
      coalesce(sum(s.total) filter (where s.status = 'cancelled'), 0)::int as cancelled_total
    from sales s where ${inRange(range)}`);

  const [feeRow] = await rowsOf(sql`
    select (
      select coalesce(sum(f.amount), 0) from sale_fees f join sales s on s.id = f.sale_id where s.status = 'completed' and ${inRange(range)}
    ) + (
      select coalesce(sum(p.delivery_fee + coalesce(p.extra_fee, 0)), 0) from sale_parcels p join sales s on s.id = p.sale_id where s.status = 'completed' and ${inRange(range)}
    ) as fees`);

  const taxRows = await rowsOf(sql`
    select t.tax_rate_percentage::float8 as rate, sum(t.taxable_incl)::int as taxable, sum(t.tax_amount)::int as tax
    from sale_tax_lines t join sales s on s.id = t.sale_id
    where s.status = 'completed' and ${inRange(range)}
    group by t.tax_rate_percentage order by t.tax_rate_percentage desc`);

  const dayRows = await rowsOf(sql`
    select ${dayOf}::text as day, count(*)::int as sales, sum(s.total)::int as total, sum(s.discount_amount)::int as discount
    from sales s where s.status = 'completed' and ${inRange(range)}
    group by 1`);
  const dayPaymentRows = await rowsOf(sql`
    select ${dayOf}::text as day, s.payment_method as method, sum(s.total)::int as total
    from sales s where s.status = 'completed' and ${inRange(range)}
    group by 1, 2`);
  const dayTaxRows = await rowsOf(sql`
    select ${dayOf}::text as day, t.tax_rate_percentage::float8 as rate, sum(t.tax_amount)::int as tax
    from sale_tax_lines t join sales s on s.id = t.sale_id
    where s.status = 'completed' and ${inRange(range)}
    group by 1, 2`);

  const paymentRows = await rowsOf(sql`
    select s.payment_method as method, count(*)::int as sales, sum(s.total)::int as total
    from sales s where s.status = 'completed' and ${inRange(range)}
    group by 1 order by total desc`);
  const fulfillmentRows = await rowsOf(sql`
    select s.fulfillment as kind, count(*)::int as sales, sum(s.total)::int as total
    from sales s where s.status = 'completed' and ${inRange(range)}
    group by 1 order by total desc`);

  const productRows = await rowsOf(sql`
    select i.sku, max(i.name_th) as name_th, max(i.name_ja) as name_ja,
           sum(i.quantity * coalesce(i.pack_contents, 1))::float8 as quantity,
           bool_or(i.sold_by_weight or coalesce(i.pack_in_kg, false)) as by_weight, sum(i.line_total)::int as revenue
    from sale_items i join sales s on s.id = i.sale_id
    where s.status = 'completed' and ${inRange(range)}
    group by i.sku order by revenue desc, i.sku limit ${topProducts}`);

  const sales = num(summaryRow.sales);
  const total = num(summaryRow.total);
  const taxRates = taxRows.map((row) => ({
    rate: num(row.rate),
    taxableIncl: num(row.taxable),
    tax: num(row.tax),
    beforeTax: num(row.taxable) - num(row.tax),
  }));
  const tax = taxRates.reduce((sum, row) => sum + row.tax, 0);

  const byDay = new Map(dayRows.map((row) => [String(row.day), row]));
  const paymentByDay = new Map<string, Record<string, number>>();
  for (const row of dayPaymentRows) {
    const key = String(row.day);
    paymentByDay.set(key, { ...(paymentByDay.get(key) ?? {}), [String(row.method)]: num(row.total) });
  }
  const taxByDay = new Map<string, Record<string, number>>();
  for (const row of dayTaxRows) {
    const key = String(row.day);
    taxByDay.set(key, { ...(taxByDay.get(key) ?? {}), [String(row.rate)]: num(row.tax) });
  }

  return {
    range,
    summary: {
      sales,
      total,
      discount: num(summaryRow.discount),
      tax,
      beforeTax: total - tax,
      deliveryCharges: num(feeRow.fees),
      average: sales > 0 ? Math.round(total / sales) : 0,
      cancelled: num(summaryRow.cancelled),
      cancelledTotal: num(summaryRow.cancelled_total),
    },
    // Every day of the period, also the quiet ones.
    days: eachDay(range).map((day) => {
      const row = byDay.get(day);
      return {
        day,
        sales: num(row?.sales),
        total: num(row?.total),
        discount: num(row?.discount),
        byPayment: paymentByDay.get(day) ?? {},
        taxByRate: taxByDay.get(day) ?? {},
      };
    }),
    payments: paymentRows.map((row) => ({ method: String(row.method), sales: num(row.sales), total: num(row.total) })),
    fulfillments: fulfillmentRows.map((row) => ({ kind: String(row.kind), sales: num(row.sales), total: num(row.total) })),
    taxRates,
    products: productRows.map((row) => ({
      sku: String(row.sku),
      nameTh: String(row.name_th),
      nameJa: String(row.name_ja),
      quantity: num(row.quantity),
      byWeight: Boolean(row.by_weight),
      revenue: num(row.revenue),
    })),
  };
}
