import "server-only";

import { and, asc, count, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { customerGroups, customers } from "@/db/schema";
import { isForeignKeyViolation, uniqueViolationName } from "@/server/db-errors";
import type { CustomerInput } from "./schema";
import { customerSearchCondition } from "./search";

export const PAGE_SIZE = 25;

// Only the fields the list shows.
export type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  groupName: string;
  isActive: boolean;
};

export type CustomerSuggestion = {
  id: string;
  name: string;
  phone: string | null;
  groupName: string;
};

export type CustomerFilter = {
  q: string;
  groupId: string | null;
  status: "all" | "active" | "inactive";
  page: number;
};

// What the edit form shows, and what goes into the audit log.
export type CustomerDetail = {
  id: string;
  name: string;
  phone: string | null;
  customerGroupId: string;
  postalCode: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
};

export type GroupOption = { id: string; name: string };

export type SaveCustomerError = "duplicate_phone" | "invalid_group" | "not_found";

export type SaveCustomerResult =
  | { ok: true; before: CustomerDetail | null; after: CustomerDetail }
  | { ok: false; error: SaveCustomerError };

const detailColumns = {
  id: customers.id,
  name: customers.name,
  phone: customers.phone,
  customerGroupId: customers.customerGroupId,
  postalCode: customers.postalCode,
  address: customers.address,
  note: customers.note,
  isActive: customers.isActive,
};

// The saved delivery details of a customer, to fill in the register's delivery form.
export async function getDeliveryDetails(id: string) {
  const [row] = await db
    .select({ name: customers.name, phone: customers.phone, postalCode: customers.postalCode, address: customers.address })
    .from(customers)
    .where(eq(customers.id, id));
  return row ?? null;
}

export async function listGroupOptions(): Promise<GroupOption[]> {
  return db
    .select({ id: customerGroups.id, name: customerGroups.name })
    .from(customerGroups)
    .orderBy(asc(sql`lower(${customerGroups.name})`));
}

export async function listCustomers(filter: CustomerFilter) {
  const conditions: SQL[] = [];
  const search = customerSearchCondition(filter.q);
  if (search) conditions.push(search);
  if (filter.groupId) conditions.push(eq(customers.customerGroupId, filter.groupId));
  if (filter.status === "active") conditions.push(eq(customers.isActive, true));
  if (filter.status === "inactive") conditions.push(eq(customers.isActive, false));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [{ total }] = await db
    .select({ total: count() })
    .from(customers)
    .where(where);

  const rows: CustomerRow[] = await db
    .select({
      id: customers.id,
      name: customers.name,
      phone: customers.phone,
      groupName: customerGroups.name,
      isActive: customers.isActive,
    })
    .from(customers)
    .innerJoin(customerGroups, eq(customerGroups.id, customers.customerGroupId))
    .where(where)
    .orderBy(asc(sql`lower(${customers.name})`), asc(customers.id))
    .limit(PAGE_SIZE)
    .offset((filter.page - 1) * PAGE_SIZE);

  return { total, rows };
}

// Live suggestions while typing: active customers only.
export async function suggestCustomers(
  query: string,
): Promise<CustomerSuggestion[]> {
  const search = customerSearchCondition(query);
  if (!search) return [];

  return db
    .select({
      id: customers.id,
      name: customers.name,
      phone: customers.phone,
      groupName: customerGroups.name,
    })
    .from(customers)
    .innerJoin(customerGroups, eq(customerGroups.id, customers.customerGroupId))
    .where(and(eq(customers.isActive, true), search))
    .orderBy(asc(sql`lower(${customers.name})`))
    .limit(8);
}

// `updatedAt` lets the edit form start fresh after every save.
export async function getCustomer(
  id: string,
): Promise<(CustomerDetail & { updatedAt: string }) | null> {
  const [row] = await db
    .select({ ...detailColumns, updatedAt: customers.updatedAt })
    .from(customers)
    .where(eq(customers.id, id));
  return row ? { ...row, updatedAt: row.updatedAt.toISOString() } : null;
}

function toSaveError(error: unknown): SaveCustomerError | null {
  if (uniqueViolationName(error) !== null) return "duplicate_phone";
  if (isForeignKeyViolation(error)) return "invalid_group";
  return null;
}

export async function createCustomer(
  input: CustomerInput,
): Promise<SaveCustomerResult> {
  try {
    const [after] = await db
      .insert(customers)
      .values(input)
      .returning(detailColumns);
    return { ok: true, before: null, after };
  } catch (error) {
    const known = toSaveError(error);
    if (known) return { ok: false, error: known };
    throw error;
  }
}

export async function updateCustomer(
  id: string,
  input: CustomerInput,
): Promise<SaveCustomerResult> {
  try {
    return await db.transaction(async (tx): Promise<SaveCustomerResult> => {
      const [before] = await tx
        .select(detailColumns)
        .from(customers)
        .where(eq(customers.id, id))
        .for("update");
      if (!before) return { ok: false, error: "not_found" };

      const [after] = await tx
        .update(customers)
        .set(input)
        .where(eq(customers.id, id))
        .returning(detailColumns);
      return { ok: true, before, after };
    });
  } catch (error) {
    const known = toSaveError(error);
    if (known) return { ok: false, error: known };
    throw error;
  }
}
