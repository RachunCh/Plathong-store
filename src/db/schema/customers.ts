import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamps } from "./columns";

// No RLS policies on purpose: with RLS enabled and no policy, Supabase's API
// roles can read nothing. The app reads and writes through the server's direct
// database connection only.

// Customers are assigned to a group; a group's only privilege is the special
// per-product price kept in `product_group_prices`.
export const customerGroups = pgTable(
  "customer_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("customer_groups_name_lower_idx").on(sql`lower(${table.name})`),
    check("customer_groups_name_check", sql`length(trim(${table.name})) > 0`),
  ],
).enableRLS();

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    // Used for member lookup at the register; unique when present.
    phone: text("phone").unique(),
    // A group that still has customers cannot be deleted.
    customerGroupId: uuid("customer_group_id")
      .notNull()
      .references(() => customerGroups.id, { onDelete: "restrict" }),
    note: text("note"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (table) => [
    index("customers_customer_group_id_idx").on(table.customerGroupId),
    check("customers_name_check", sql`length(trim(${table.name})) > 0`),
  ],
).enableRLS();

export type CustomerGroup = typeof customerGroups.$inferSelect;
export type Customer = typeof customers.$inferSelect;
