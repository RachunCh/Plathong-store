import "server-only";

import { and, count, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { sales } from "@/db/schema";
import { normalizeQuery } from "@/server/customers/search";
import type { Carrier } from "./delivery";
import type { SaleFilter } from "./list-filter";

export const PAGE_SIZE = 25;

// Only what the list shows (no phone, address, user ids or request ids).
export type SaleRow = {
  id: string;
  receiptNumber: string;
  createdAt: string;
  // The customer, or the delivery recipient when there is no customer; null for a walk-in.
  name: string | null;
  total: number;
  paymentMethod: "cash" | "bank_transfer" | "cod";
  fulfillment: "pickup" | "delivery";
  carrier: Carrier | null;
  trackingNumber: string | null;
  deliveryStatus: "preparing" | "shipped" | "delivered" | null;
  status: "completed" | "cancelled";
};

export type SaleSuggestion = {
  id: string;
  receiptNumber: string;
  createdAt: string;
  name: string | null;
  total: number;
  status: "completed" | "cancelled";
};

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

// Receipt number, customer or recipient name, tracking number; ignoring case, spaces and
// full-width characters, like every other search.
export function saleSearchCondition(query: string): SQL | undefined {
  const normalized = normalizeQuery(query);
  if (!normalized) return undefined;
  const pattern = `%${escapeLike(normalized)}%`;
  const plain = (column: typeof sales.customerName | typeof sales.deliveryName) =>
    sql`replace(lower(normalize(coalesce(${column}, ''), NFKC)), ' ', '') like ${pattern}`;
  return or(
    sql`lower(${sales.receiptNumber}) like ${pattern}`,
    plain(sales.customerName),
    plain(sales.deliveryName),
    sql`lower(coalesce(${sales.trackingNumber}, '')) like ${pattern}`,
  );
}

function conditionsOf(filter: SaleFilter): SQL | undefined {
  const conditions: SQL[] = [];
  const search = saleSearchCondition(filter.q);
  if (search) conditions.push(search);
  if (filter.from) {
    conditions.push(sql`${sales.createdAt} >= (${filter.from}::date)::timestamp at time zone 'Asia/Tokyo'`);
  }
  if (filter.to) {
    conditions.push(sql`${sales.createdAt} < ((${filter.to}::date + 1)::timestamp at time zone 'Asia/Tokyo')`);
  }
  if (filter.payment) conditions.push(eq(sales.paymentMethod, filter.payment));
  if (filter.status) conditions.push(eq(sales.status, filter.status));
  if (filter.kind === "pickup" || filter.kind === "delivery") {
    conditions.push(eq(sales.fulfillment, filter.kind));
  } else if (filter.kind) {
    conditions.push(eq(sales.status, "completed"), eq(sales.deliveryStatus, filter.kind));
  }
  return conditions.length > 0 ? and(...conditions) : undefined;
}

// A stable order (newest first, id as the tie-break) so infinite scroll never repeats or
// skips a row.
export async function listSales(filter: SaleFilter) {
  const where = conditionsOf(filter);
  const [{ total }] = await db.select({ total: count() }).from(sales).where(where);

  const rows = await db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      createdAt: sales.createdAt,
      customerName: sales.customerName,
      deliveryName: sales.deliveryName,
      total: sales.total,
      paymentMethod: sales.paymentMethod,
      fulfillment: sales.fulfillment,
      carrier: sales.carrier,
      trackingNumber: sales.trackingNumber,
      deliveryStatus: sales.deliveryStatus,
      status: sales.status,
    })
    .from(sales)
    .where(where)
    .orderBy(desc(sales.createdAt), desc(sales.id))
    .limit(PAGE_SIZE)
    .offset((filter.page - 1) * PAGE_SIZE);

  return {
    total,
    rows: rows.map(
      (row): SaleRow => ({
        id: row.id,
        receiptNumber: row.receiptNumber,
        createdAt: row.createdAt.toISOString(),
        name: row.customerName ?? row.deliveryName,
        total: row.total,
        paymentMethod: row.paymentMethod as SaleRow["paymentMethod"],
        fulfillment: row.fulfillment as SaleRow["fulfillment"],
        carrier: row.carrier as Carrier | null,
        trackingNumber: row.trackingNumber,
        deliveryStatus: row.deliveryStatus as SaleRow["deliveryStatus"],
        status: row.status as SaleRow["status"],
      }),
    ),
  };
}

// Live suggestions while typing: the newest matching sales.
export async function suggestSales(query: string): Promise<SaleSuggestion[]> {
  const search = saleSearchCondition(query);
  if (!search) return [];
  const rows = await db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      createdAt: sales.createdAt,
      customerName: sales.customerName,
      deliveryName: sales.deliveryName,
      total: sales.total,
      status: sales.status,
    })
    .from(sales)
    .where(search)
    .orderBy(desc(sales.createdAt), desc(sales.id))
    .limit(8);
  return rows.map((row) => ({
    id: row.id,
    receiptNumber: row.receiptNumber,
    createdAt: row.createdAt.toISOString(),
    name: row.customerName ?? row.deliveryName,
    total: row.total,
    status: row.status as SaleSuggestion["status"],
  }));
}
