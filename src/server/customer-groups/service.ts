import "server-only";

import { count, countDistinct, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { customerGroups, customers, productGroupPrices } from "@/db/schema";
import { isForeignKeyViolation, isUniqueViolation } from "@/server/db-errors";
import type { CustomerGroupInput } from "./schema";

// Only the fields the screen shows.
export type CustomerGroupRow = {
  id: string;
  name: string;
  customerCount: number;
  priceCount: number;
};

export type CustomerGroupSnapshot = { id: string; name: string };

export type SaveGroupResult =
  | {
      ok: true;
      before: CustomerGroupSnapshot | null;
      after: CustomerGroupSnapshot;
    }
  | { ok: false; error: "duplicate_name" | "not_found" };

export type DeleteGroupResult =
  | { ok: true; group: CustomerGroupSnapshot; removedPriceCount: number }
  | { ok: false; error: "has_customers" | "not_found" };

export async function listCustomerGroups(): Promise<CustomerGroupRow[]> {
  return db
    .select({
      id: customerGroups.id,
      name: customerGroups.name,
      customerCount: countDistinct(customers.id),
      priceCount: countDistinct(productGroupPrices.productId),
    })
    .from(customerGroups)
    .leftJoin(customers, eq(customers.customerGroupId, customerGroups.id))
    .leftJoin(
      productGroupPrices,
      eq(productGroupPrices.customerGroupId, customerGroups.id),
    )
    .groupBy(customerGroups.id)
    .orderBy(sql`lower(${customerGroups.name})`);
}

export async function getCustomerGroup(
  id: string,
): Promise<(CustomerGroupRow & { updatedAt: string }) | null> {
  const [row] = await db
    .select({
      id: customerGroups.id,
      name: customerGroups.name,
      customerCount: sql<number>`(select count(*)::int from customers c where c.customer_group_id = customer_groups.id)`,
      priceCount: sql<number>`(select count(*)::int from product_group_prices g where g.customer_group_id = customer_groups.id)`,
      updatedAt: customerGroups.updatedAt,
    })
    .from(customerGroups)
    .where(eq(customerGroups.id, id));
  return row ? { ...row, updatedAt: row.updatedAt.toISOString() } : null;
}

export async function createCustomerGroup(
  input: CustomerGroupInput,
): Promise<SaveGroupResult> {
  try {
    const [after] = await db
      .insert(customerGroups)
      .values({ name: input.name })
      .returning({ id: customerGroups.id, name: customerGroups.name });
    return { ok: true, before: null, after };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "duplicate_name" };
    throw error;
  }
}

export async function renameCustomerGroup(
  id: string,
  input: CustomerGroupInput,
): Promise<SaveGroupResult> {
  try {
    return await db.transaction(async (tx): Promise<SaveGroupResult> => {
      const [before] = await tx
        .select({ id: customerGroups.id, name: customerGroups.name })
        .from(customerGroups)
        .where(eq(customerGroups.id, id))
        .for("update");
      if (!before) return { ok: false, error: "not_found" };

      const [after] = await tx
        .update(customerGroups)
        .set({ name: input.name })
        .where(eq(customerGroups.id, id))
        .returning({ id: customerGroups.id, name: customerGroups.name });
      return { ok: true, before, after };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "duplicate_name" };
    throw error;
  }
}

// A group that still has customers cannot be deleted. Deleting a group also
// removes the special prices set for it, and the count is returned for the
// audit log.
export async function deleteCustomerGroup(
  id: string,
): Promise<DeleteGroupResult> {
  try {
    return await db.transaction(async (tx): Promise<DeleteGroupResult> => {
      const [group] = await tx
        .select({ id: customerGroups.id, name: customerGroups.name })
        .from(customerGroups)
        .where(eq(customerGroups.id, id))
        .for("update");
      if (!group) return { ok: false, error: "not_found" };

      const [customerUsage] = await tx
        .select({ total: count() })
        .from(customers)
        .where(eq(customers.customerGroupId, id));
      if (customerUsage.total > 0) return { ok: false, error: "has_customers" };

      const [priceUsage] = await tx
        .select({ total: count() })
        .from(productGroupPrices)
        .where(eq(productGroupPrices.customerGroupId, id));

      await tx.delete(customerGroups).where(eq(customerGroups.id, id));
      return { ok: true, group, removedPriceCount: priceUsage.total };
    });
  } catch (error) {
    // A customer was added to the group at the same moment.
    if (isForeignKeyViolation(error)) {
      return { ok: false, error: "has_customers" };
    }
    throw error;
  }
}
