import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { userProfiles } from "./access";
import { timestamps } from "./columns";
import { customerGroups } from "./customers";

// No RLS policies on purpose: with RLS enabled and no policy, Supabase's API
// roles can read nothing. The app reads and writes through the server's direct
// database connection only.

// Money is stored as whole yen (integer). All prices are tax-included.

export const taxRates = pgTable(
  "tax_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    // numeric(5,2) comes back as a string, e.g. "10.00".
    ratePercentage: numeric("rate_percentage", { precision: 5, scale: 2 })
      .notNull()
      .unique(),
    isActive: boolean("is_active").notNull().default(true),
    // The rate a new product starts with. At most one rate is the default, and it
    // must be active.
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    check(
      "tax_rates_rate_check",
      sql`${table.ratePercentage} >= 0 and ${table.ratePercentage} <= 100`,
    ),
    check(
      "tax_rates_default_active_check",
      sql`not ${table.isDefault} or ${table.isActive}`,
    ),
    uniqueIndex("tax_rates_one_default_idx")
      .on(table.isDefault)
      .where(sql`${table.isDefault}`),
  ],
).enableRLS();

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("categories_name_th_lower_idx").on(sql`lower(${table.nameTh})`),
    uniqueIndex("categories_name_ja_lower_idx").on(sql`lower(${table.nameJa})`),
    check(
      "categories_names_check",
      sql`length(trim(${table.nameTh})) > 0 and length(trim(${table.nameJa})) > 0`,
    ),
  ],
).enableRLS();

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sku: text("sku").notNull().unique(),
    // One barcode per product; unique when present.
    barcode: text("barcode").unique(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "restrict",
    }),
    taxRateId: uuid("tax_rate_id")
      .notNull()
      .references(() => taxRates.id, { onDelete: "restrict" }),
    // Tax-included, always above zero: free items use the explicit free sale
    // mode, never a zero price.
    standardPrice: integer("standard_price").notNull(),
    // Purchase cost, tax-included whole yen like the prices. Empty means not set.
    // Only used for profit reports and only visible with `product.cost.view`.
    costPrice: integer("cost_price"),
    // Path of the photo inside the public `product-images` storage bucket.
    imagePath: text("image_path"),
    // Kept in step with `stock_movements` inside one transaction. Up to 3 decimals, and
    // only for products sold by weight; every other product holds whole numbers.
    stockQuantity: numeric("stock_quantity", { precision: 12, scale: 3, mode: "number" })
      .notNull()
      .default(0),
    // Sold by weight (for example per kg): quantities at the register and in stock may
    // have up to 3 decimals, such as 0.786.
    soldByWeight: boolean("sold_by_weight").notNull().default(false),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (table) => [
    index("products_category_id_idx").on(table.categoryId),
    index("products_tax_rate_id_idx").on(table.taxRateId),
    check("products_standard_price_check", sql`${table.standardPrice} > 0`),
    check(
      "products_cost_price_check",
      sql`${table.costPrice} is null or ${table.costPrice} >= 0`,
    ),
    check("products_stock_quantity_check", sql`${table.stockQuantity} >= 0`),
    check(
      "products_stock_whole_check",
      sql`${table.soldByWeight} or ${table.stockQuantity} = trunc(${table.stockQuantity})`,
    ),
    check(
      "products_low_stock_threshold_check",
      sql`${table.lowStockThreshold} >= 0`,
    ),
    check("products_sku_check", sql`length(trim(${table.sku})) > 0`),
  ],
).enableRLS();

// Optional special price for a customer group. Without a row, customers in the
// group pay the product's standard price.
export const productGroupPrices = pgTable(
  "product_group_prices",
  {
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    customerGroupId: uuid("customer_group_id")
      .notNull()
      .references(() => customerGroups.id, { onDelete: "cascade" }),
    price: integer("price").notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.customerGroupId] }),
    index("product_group_prices_group_idx").on(table.customerGroupId),
    check("product_group_prices_price_check", sql`${table.price} > 0`),
  ],
).enableRLS();

// The managed list of names a pack can have (Box, Dozen, Bag ...), picked on the product form.
export const packNames = pgTable(
  "pack_names",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("pack_names_name_th_lower_idx").on(sql`lower(${table.nameTh})`),
    uniqueIndex("pack_names_name_ja_lower_idx").on(sql`lower(${table.nameJa})`),
    check(
      "pack_names_names_check",
      sql`length(trim(${table.nameTh})) > 0 and length(trim(${table.nameJa})) > 0`,
    ),
  ],
).enableRLS();

// A second way to sell a product: a fixed pack (Box of 10, Bag of 0.25 kg) with its own
// tax-included price. Selling one pack takes `contents` out of the product's stock. One pack
// per product for now (the unique index on product_id); drop it to allow several.
export const productPacks = pgTable(
  "product_packs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    packNameId: uuid("pack_name_id")
      .notNull()
      .references(() => packNames.id, { onDelete: "restrict" }),
    // In the product's own unit: pieces, or kg for a product sold by weight.
    contents: numeric("contents", { precision: 9, scale: 3, mode: "number" }).notNull(),
    price: integer("price").notNull(),
    // Unique among packs here; the service also keeps it apart from product barcodes.
    barcode: text("barcode").unique(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("product_packs_product_idx").on(table.productId),
    index("product_packs_pack_name_idx").on(table.packNameId),
    check("product_packs_contents_check", sql`${table.contents} > 0 and ${table.contents} <= 9999`),
    check("product_packs_price_check", sql`${table.price} > 0`),
  ],
).enableRLS();

// Optional special price of a pack for a customer group.
export const productPackGroupPrices = pgTable(
  "product_pack_group_prices",
  {
    packId: uuid("pack_id")
      .notNull()
      .references(() => productPacks.id, { onDelete: "cascade" }),
    customerGroupId: uuid("customer_group_id")
      .notNull()
      .references(() => customerGroups.id, { onDelete: "cascade" }),
    price: integer("price").notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.packId, table.customerGroupId] }),
    index("product_pack_group_prices_group_idx").on(table.customerGroupId),
    check("product_pack_group_prices_price_check", sql`${table.price} > 0`),
  ],
).enableRLS();

// A set: several products sold together at prices of their own (Soup set: 1 noodles at ¥300 + 2 eggs at
// ¥80). There is no expiry and no group price; a set is just switched on or off. The register adds
// the whole set by its name, and the sale keeps one line per product at the set's price.
export const productSets = pgTable(
  "product_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("product_sets_name_th_lower_idx").on(sql`lower(${table.nameTh})`),
    uniqueIndex("product_sets_name_ja_lower_idx").on(sql`lower(${table.nameJa})`),
    check("product_sets_names_check", sql`length(trim(${table.nameTh})) > 0 and length(trim(${table.nameJa})) > 0`),
  ],
).enableRLS();

// What a set holds: each product once, how many of it one set contains, and its tax-included price
// inside the set (per unit).
export const productSetItems = pgTable(
  "product_set_items",
  {
    setId: uuid("set_id")
      .notNull()
      .references(() => productSets.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    price: integer("price").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.setId, table.productId] }),
    index("product_set_items_product_idx").on(table.productId),
    check("product_set_items_quantity_check", sql`${table.quantity} between 1 and 99`),
    check("product_set_items_price_check", sql`${table.price} > 0`),
  ],
).enableRLS();

// Append-only: a database trigger (see migrations) rejects UPDATE and DELETE.
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    // Signed: positive adds stock, negative removes it.
    quantityChange: numeric("quantity_change", { precision: 12, scale: 3, mode: "number" }).notNull(),
    quantityAfter: numeric("quantity_after", { precision: 12, scale: 3, mode: "number" }).notNull(),
    reason: text("reason").notNull(),
    note: text("note"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => userProfiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("stock_movements_product_created_idx").on(
      table.productId,
      table.createdAt,
    ),
    check("stock_movements_change_check", sql`${table.quantityChange} <> 0`),
    check("stock_movements_after_check", sql`${table.quantityAfter} >= 0`),
    check(
      "stock_movements_reason_check",
      sql`${table.reason} in ('stock_in', 'adjustment', 'sale', 'return')`,
    ),
    check(
      "stock_movements_adjustment_note_check",
      sql`${table.reason} <> 'adjustment' or length(trim(coalesce(${table.note}, ''))) > 0`,
    ),
  ],
).enableRLS();

export type TaxRate = typeof taxRates.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type ProductGroupPrice = typeof productGroupPrices.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
