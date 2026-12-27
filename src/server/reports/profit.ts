import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { FEE_TAX_RATE } from "@/server/sales/delivery";
import { type ReportRange, eachDay } from "./range";

// The Profit report. SENSITIVE: it is built from the cost prices, so only the Owner may ever
// call this (the page, the permission and the Roles screen all enforce that). Nothing in here
// may reach anyone else: not in a response, a list, an export or a log.
//
// How profit is worked out, per sale line sold in the period (cancelled sales left out):
//  - revenue = the line's price after its share of the discount (a discount is given per tax rate and
//    spread over everything of that rate in proportion to what it cost the customer, the delivery charges
//    included, so only the products' share counts here; an older sale had one discount on the whole receipt,
//    spread over every line);
//  - cost = the cost price the product had WHEN IT WAS SOLD (kept on the line) x quantity;
//  - "before tax" figures take the line's own tax rate out of both revenue and cost, so they
//    show the real profit; the "tax-included" figures are the same without that.
// Lines whose product had no cost price are NOT counted (they would look like 100% profit) and
// are reported separately. Delivery charges are not part of the profit.

export type ProfitFigures = {
  revenueIncl: number;
  costIncl: number;
  profitIncl: number;
  revenueExcl: number;
  costExcl: number;
  profitExcl: number;
  // Profit before tax as a percentage of revenue before tax, one decimal; null with no revenue.
  marginPercent: number | null;
};

export type ProfitReport = {
  range: ReportRange;
  totals: ProfitFigures;
  uncovered: { lines: number; revenueIncl: number };
  deliveryChargesLeftOut: number;
  days: ({ day: string } & ProfitFigures)[];
  products: ({ sku: string; nameTh: string; nameJa: string; quantity: number; byWeight: boolean; linesWithoutCost: number } & ProfitFigures)[];
};

type Row = Record<string, unknown>;
const rowsOf = async (query: ReturnType<typeof sql>): Promise<Row[]> => Array.from((await db.execute(query)) as unknown as Row[]);
const num = (value: unknown) => Number(value ?? 0);

function figures(row: Row | undefined): ProfitFigures {
  const revenueIncl = Math.round(num(row?.rev_incl));
  const costIncl = Math.round(num(row?.cost_incl));
  const revenueExcl = Math.round(num(row?.rev_excl));
  const costExcl = Math.round(num(row?.cost_excl));
  const profitExcl = revenueExcl - costExcl;
  return {
    revenueIncl,
    costIncl,
    profitIncl: revenueIncl - costIncl,
    revenueExcl,
    costExcl,
    profitExcl,
    marginPercent: revenueExcl > 0 ? Math.round((profitExcl / revenueExcl) * 1000) / 10 : null,
  };
}

export async function loadProfitReport(range: ReportRange): Promise<ProfitReport> {
  const inRange = sql`s.created_at >= (${range.from}::date)::timestamp at time zone 'Asia/Tokyo' and s.created_at < ((${range.to}::date + 1)::timestamp at time zone 'Asia/Tokyo')`;
  const lines = sql`
    select (s.created_at at time zone 'Asia/Tokyo')::date::text as day,
           i.sku, i.name_th, i.name_ja,
           -- In the product's own unit (a pack line counts the packs times what is in each).
           (i.quantity * coalesce(i.pack_contents, 1))::float8 as qty,
           (i.sold_by_weight or coalesce(i.pack_in_kg, false)) as sold_by_weight,
           i.unit_cost,
           case
             when exists (select 1 from sale_discounts d0 where d0.sale_id = s.id) then
               case when rb.base = 0 then 0 else i.line_total::float8 * (1 - coalesce(d.amount, 0)::float8 / (rb.base + case when i.tax_rate_percentage = ${FEE_TAX_RATE} then coalesce(fb.fee, 0) else 0 end)) end
             when s.subtotal = 0 then 0
             else i.line_total::float8 * s.total / s.subtotal
           end as rev_incl,
           1 + i.tax_rate_percentage::float8 / 100 as factor,
           i.unit_cost::float8 * i.quantity::float8 as cost_incl
    from sale_items i join sales s on s.id = i.sale_id
    -- the delivery charges of the sale (all at the fee rate), which a discount on that rate also comes off
    left join (
      select sale_id, sum(amount) as fee from (
        select sale_id, amount from sale_fees
        union all
        select sale_id, delivery_fee + coalesce(extra_fee, 0) from sale_parcels
      ) charges group by sale_id
    ) fb on fb.sale_id = i.sale_id
    -- what the products of this line's tax rate cost in the sale, and the discount given on that rate
    left join (select sale_id, tax_rate_percentage, sum(line_total) as base from sale_items group by sale_id, tax_rate_percentage) rb
      on rb.sale_id = i.sale_id and rb.tax_rate_percentage = i.tax_rate_percentage
    left join sale_discounts d on d.sale_id = i.sale_id and d.tax_rate_percentage = i.tax_rate_percentage
    where s.status = 'completed' and ${inRange}`;
  const sums = sql`
    coalesce(sum(rev_incl) filter (where unit_cost is not null), 0) as rev_incl,
    coalesce(sum(cost_incl) filter (where unit_cost is not null), 0) as cost_incl,
    coalesce(sum(rev_incl / factor) filter (where unit_cost is not null), 0) as rev_excl,
    coalesce(sum(cost_incl / factor) filter (where unit_cost is not null), 0) as cost_excl`;

  const [totalRow] = await rowsOf(sql`
    with l as (${lines})
    select ${sums},
           count(*) filter (where unit_cost is null)::int as missing_lines,
           coalesce(sum(rev_incl) filter (where unit_cost is null), 0) as missing_rev
    from l`);
  const dayRows = await rowsOf(sql`with l as (${lines}) select day, ${sums} from l group by day`);
  const productRows = await rowsOf(sql`
    with l as (${lines})
    select sku, max(name_th) as name_th, max(name_ja) as name_ja,
           sum(qty) filter (where unit_cost is not null) as qty, bool_or(sold_by_weight) as by_weight,
           count(*) filter (where unit_cost is null)::int as missing_lines, ${sums}
    from l group by sku`);
  const [feeRow] = await rowsOf(sql`
    select (
      select coalesce(sum(f.amount), 0) from sale_fees f join sales s on s.id = f.sale_id where s.status = 'completed' and ${inRange}
    ) + (
      select coalesce(sum(p.delivery_fee + coalesce(p.extra_fee, 0)), 0) from sale_parcels p join sales s on s.id = p.sale_id where s.status = 'completed' and ${inRange}
    ) as fees`);

  const byDay = new Map(dayRows.map((row) => [String(row.day), row]));
  const products = productRows
    .map((row) => ({
      sku: String(row.sku),
      nameTh: String(row.name_th),
      nameJa: String(row.name_ja),
      quantity: num(row.qty),
      byWeight: Boolean(row.by_weight),
      linesWithoutCost: num(row.missing_lines),
      ...figures(row),
    }))
    // Best profit first; products with nothing to count at the end.
    .sort((a, b) => b.profitExcl - a.profitExcl || a.sku.localeCompare(b.sku));

  return {
    range,
    totals: figures(totalRow),
    uncovered: { lines: num(totalRow.missing_lines), revenueIncl: Math.round(num(totalRow.missing_rev)) },
    deliveryChargesLeftOut: num(feeRow.fees),
    days: eachDay(range).map((day) => ({ day, ...figures(byDay.get(day)) })),
    products,
  };
}
