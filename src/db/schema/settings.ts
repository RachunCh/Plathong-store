import { sql } from "drizzle-orm";
import { check, integer, pgTable, text } from "drizzle-orm/pg-core";
import { timestamps } from "./columns";

// No RLS policies on purpose (see catalog.ts). One row only (id = 1): the store's details
// as printed on receipts and delivery notes.
export const storeSettings = pgTable(
  "store_settings",
  {
    id: integer("id").primaryKey().default(1),
    companyNameJa: text("company_name_ja").notNull(),
    companyNameEn: text("company_name_en").notNull(),
    postalCode: text("postal_code").notNull(),
    addressJa: text("address_ja").notNull(),
    addressEn: text("address_en").notNull(),
    phone: text("phone").notNull(),
    email: text("email"),
    // Registered Invoice Issuer Number (適格請求書発行事業者の登録番号): T + 13 digits.
    // Empty until the store has one; receipts show it only when it is set.
    tNumber: text("t_number"),
    ...timestamps,
  },
  (table) => [
    check("store_settings_single_row_check", sql`${table.id} = 1`),
    check("store_settings_t_number_check", sql`${table.tNumber} is null or ${table.tNumber} ~ '^T[0-9]{13}$'`),
    check("store_settings_postal_code_check", sql`${table.postalCode} ~ '^[0-9]{3}-[0-9]{4}$'`),
  ],
).enableRLS();

export type StoreSettings = typeof storeSettings.$inferSelect;
