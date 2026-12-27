import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { userProfiles } from "./access";
import { products, taxRates } from "./catalog";
import { customers } from "./customers";

// No RLS policies on purpose (see catalog.ts). Money is whole yen, tax-included.
//
// A sale keeps its own copy of everything that was true when it was made (names, prices,
// tax rates, the customer's name), so later edits to a product or customer never change
// an old receipt. Sales are never deleted; a mistake is fixed by cancelling the sale,
// which puts the stock back.

// The last receipt number used in each year (receipt numbers restart every year).
export const receiptCounters = pgTable("receipt_counters", {
  year: integer("year").primaryKey(),
  lastNumber: integer("last_number").notNull(),
}).enableRLS();

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // e.g. 2026-000123
    receiptNumber: text("receipt_number").notNull().unique(),
    status: text("status").notNull().default("completed"),
    // Made by the register for each attempt to pay. Sending the same request twice (a
    // double click, a retry after a bad connection) finds the sale that already exists
    // instead of making another.
    requestId: uuid("request_id").unique(),

    // Optional: a walk-in guest has no customer. The name and group are copied so the
    // receipt still reads the same if the customer is renamed later.
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "restrict" }),
    customerName: text("customer_name"),
    customerGroupName: text("customer_group_name"),

    // Sum of the lines, tax-included, before the discount.
    subtotal: integer("subtotal").notNull(),
    discountType: text("discount_type").notNull().default("none"),
    // Yen for "amount", a whole percent for "percent", 0 for "none".
    discountValue: integer("discount_value").notNull().default(0),
    // The yen actually taken off the subtotal.
    discountAmount: integer("discount_amount").notNull().default(0),
    // Why a discount was given (required for every new discount; older sales have none). The discount
    // itself is kept per tax rate in sale_discounts; discount_type is "amount" (the total yen) or "none".
    discountNote: text("discount_note"),
    // A free note the cashier wrote for the customer: it is printed on the A4 delivery note (unlike the discount
    // and free-sale notes, which stay on screen). Optional.
    printNote: text("print_note"),
    // What the customer pays, tax-included.
    total: integer("total").notNull(),

    // "cod" is cash on delivery (代引き): the carrier collects the money, so nothing is
    // taken at the counter.
    paymentMethod: text("payment_method").notNull(),
    // Cash only: what the customer handed over and the change given back.
    cashReceived: integer("cash_received"),
    changeGiven: integer("change_given"),

    // Store pickup, or home delivery with where to and by whom. A delivery keeps its own
    // copy of the address (the customer may move later).
    fulfillment: text("fulfillment").notNull().default("pickup"),
    deliveryName: text("delivery_name"),
    deliveryPhone: text("delivery_phone"),
    deliveryPostalCode: text("delivery_postal_code"),
    deliveryAddress: text("delivery_address"),
    // Chosen at the register; the tracking number and status are filled in when it ships.
    carrier: text("carrier"),
    trackingNumber: text("tracking_number"),
    deliveryStatus: text("delivery_status"),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),

    createdBy: uuid("created_by")
      .notNull()
      .references(() => userProfiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),

    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by").references(() => userProfiles.id, { onDelete: "restrict" }),
    cancelReason: text("cancel_reason"),

    // Set when some lines were given away free (¥0): why (gift, for the manufacturer, other with a
    // note). The free lines are the ones with price_source 'free'.
    freeReason: text("free_reason"),
    freeNote: text("free_note"),

    // A cash-on-delivery order that has not shipped can have its items changed. Each change adds a
    // revision (0 = as first made); the version before it is kept in sale_revisions.
    revision: integer("revision").notNull().default(0),
    revisedAt: timestamp("revised_at", { withTimezone: true }),
    revisedBy: uuid("revised_by").references(() => userProfiles.id, { onDelete: "restrict" }),
  },
  (table) => [
    index("sales_created_at_idx").on(table.createdAt),
    index("sales_customer_idx").on(table.customerId),
    check("sales_status_check", sql`${table.status} in ('completed', 'cancelled')`),
    check("sales_payment_method_check", sql`${table.paymentMethod} in ('cash', 'bank_transfer', 'cod')`),
    check("sales_fulfillment_check", sql`${table.fulfillment} in ('pickup', 'delivery')`),
    check("sales_cod_delivery_check", sql`${table.paymentMethod} <> 'cod' or ${table.fulfillment} = 'delivery'`),
    check("sales_carrier_check", sql`${table.carrier} is null or ${table.carrier} in ('yamato', 'sagawa', 'japan_post', 'other')`),
    check("sales_delivery_status_check", sql`${table.deliveryStatus} is null or ${table.deliveryStatus} in ('preparing', 'shipped', 'delivered')`),
    check(
      "sales_delivery_fields_check",
      sql`(${table.fulfillment} = 'pickup' and ${table.deliveryName} is null and ${table.deliveryPhone} is null and ${table.deliveryPostalCode} is null
            and ${table.deliveryAddress} is null and ${table.carrier} is null and ${table.trackingNumber} is null and ${table.deliveryStatus} is null
            and ${table.shippedAt} is null and ${table.deliveredAt} is null)
        or (${table.fulfillment} = 'delivery' and length(trim(coalesce(${table.deliveryName}, ''))) > 0
            -- the phone is optional (null), but never an empty string
            and (${table.deliveryPhone} is null or length(trim(${table.deliveryPhone})) > 0)
            and ${table.deliveryPostalCode} ~ '^[0-9]{3}-[0-9]{4}$' and length(trim(coalesce(${table.deliveryAddress}, ''))) > 0
            and ${table.carrier} is not null and ${table.deliveryStatus} is not null)`,
    ),
    check("sales_discount_type_check", sql`${table.discountType} in ('none', 'amount', 'percent')`),
    check(
      "sales_discount_consistent_check",
      sql`(${table.discountType} = 'none' and ${table.discountValue} = 0 and ${table.discountAmount} = 0)
        or (${table.discountType} = 'amount' and ${table.discountValue} > 0 and ${table.discountAmount} = ${table.discountValue})
        or (${table.discountType} = 'percent' and ${table.discountValue} between 1 and 100 and ${table.discountAmount} >= 0)`,
    ),
    // A note goes with every free sale now (older ones with gift / manufacturer have none).
    check(
      "sales_free_check",
      sql`(${table.freeReason} is null and ${table.freeNote} is null)
        or (${table.freeReason} in ('gift', 'manufacturer') and (${table.freeNote} is null or length(trim(${table.freeNote})) > 0))
        or (${table.freeReason} = 'other' and length(trim(coalesce(${table.freeNote}, ''))) > 0)`,
    ),
    check("sales_discount_note_check", sql`${table.discountNote} is null or length(trim(${table.discountNote})) > 0`),
    check("sales_print_note_check", sql`${table.printNote} is null or length(trim(${table.printNote})) between 1 and 300`),
    // A sale that is entirely free adds up to 0.
    check("sales_amounts_check", sql`${table.subtotal} >= 0 and ${table.discountAmount} <= ${table.subtotal} and ${table.total} = ${table.subtotal} - ${table.discountAmount}`),
    check(
      "sales_cash_check",
      sql`(${table.paymentMethod} = 'cash' and ${table.cashReceived} is not null and ${table.cashReceived} >= ${table.total} and ${table.changeGiven} = ${table.cashReceived} - ${table.total})
        or (${table.paymentMethod} in ('bank_transfer', 'cod') and ${table.cashReceived} is null and ${table.changeGiven} is null)`,
    ),
    check(
      "sales_cancel_check",
      sql`(${table.status} = 'completed' and ${table.cancelledAt} is null and ${table.cancelledBy} is null and ${table.cancelReason} is null)
        or (${table.status} = 'cancelled' and ${table.cancelledAt} is not null and ${table.cancelledBy} is not null and length(trim(coalesce(${table.cancelReason}, ''))) > 0)`,
    ),
  ],
).enableRLS();

export const saleItems = pgTable(
  "sale_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    // Copied from the product at the time of the sale.
    sku: text("sku").notNull(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    // Set when a pack was sold (Box of 10): its name, and how much stock one pack uses, both as they
    // were at the time. Then `quantity` counts packs and the stock taken is quantity x pack_contents.
    // No foreign key on pack_id: the pack may be removed from the product later.
    packId: uuid("pack_id"),
    packNameTh: text("pack_name_th"),
    packNameJa: text("pack_name_ja"),
    packContents: numeric("pack_contents", { precision: 9, scale: 3, mode: "number" }),
    // The contents are kg (the product was sold by weight), so the receipt can say "0.25 kg".
    packInKg: boolean("pack_in_kg"),
    // Set when the line came from a set (Soup set): its name as it was, and how many sets were sold. Then
    // `quantity` is what one set holds of the product times `set_count`, and the price is the set's price.
    // No foreign key on set_id: the set may be changed later.
    setId: uuid("set_id"),
    setNameTh: text("set_name_th"),
    setNameJa: text("set_name_ja"),
    setCount: integer("set_count"),
    // Up to 3 decimals for products sold by weight (0.786 kg).
    quantity: numeric("quantity", { precision: 9, scale: 3, mode: "number" }).notNull(),
    // Copied from the product: the price is per kg and the quantity is a weight in kg.
    soldByWeight: boolean("sold_by_weight").notNull().default(false),
    // The product's cost price when it was sold (tax-included, per unit or per kg), kept so the
    // profit report of a past sale never changes when the cost changes later. Null when no cost
    // was set. SENSITIVE: only the Owner's profit report reads it; never put it on a receipt, in a
    // list, in a response to the register or in an export for anyone else.
    unitCost: integer("unit_cost"),
    // Tax-included price of one unit (per kg for a weight product), and where it came from.
    unitPrice: integer("unit_price").notNull(),
    priceSource: text("price_source").notNull(),
    lineTotal: integer("line_total").notNull(),
    taxRateId: uuid("tax_rate_id")
      .notNull()
      .references(() => taxRates.id, { onDelete: "restrict" }),
    taxRatePercentage: numeric("tax_rate_percentage", { precision: 5, scale: 2 }).notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    index("sale_items_sale_idx").on(table.saleId, table.position),
    index("sale_items_product_idx").on(table.productId),
    // One line per product and pack option (the product itself, or one of its packs).
    uniqueIndex("sale_items_sale_product_idx").on(
      table.saleId,
      table.productId,
      sql`coalesce(${table.packId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      // The same product bought loose and inside a set is two lines.
      sql`coalesce(${table.setId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      // A free line and a paid line of the same product are two lines.
      sql`(${table.priceSource} = 'free')`,
    ),
    check(
      "sale_items_pack_check",
      sql`(${table.packId} is null and ${table.packNameTh} is null and ${table.packNameJa} is null and ${table.packContents} is null and ${table.packInKg} is null)
        or (${table.packId} is not null and ${table.packNameTh} is not null and ${table.packNameJa} is not null and ${table.packInKg} is not null and ${table.packContents} > 0 and not ${table.soldByWeight} and ${table.quantity} = trunc(${table.quantity}))`,
    ),
    check("sale_items_quantity_check", sql`${table.quantity} > 0 and ${table.quantity} <= 9999`),
    // Paid lines have a price above zero; a free line (given away) is exactly 0.
    check(
      "sale_items_price_check",
      sql`(${table.priceSource} = 'free' and ${table.unitPrice} = 0) or (${table.priceSource} <> 'free' and ${table.unitPrice} > 0)`,
    ),
    check("sale_items_source_check", sql`${table.priceSource} in ('standard', 'group', 'free', 'set')`),
    // A line from a set has all the set's fields and the price source "set"; no other line has any.
    check(
      "sale_items_set_check",
      sql`(${table.setId} is null and ${table.setNameTh} is null and ${table.setNameJa} is null and ${table.setCount} is null and ${table.priceSource} <> 'set')
        or (${table.setId} is not null and ${table.setNameTh} is not null and ${table.setNameJa} is not null and ${table.setCount} > 0 and ${table.priceSource} = 'set'
            and ${table.packId} is null and not ${table.soldByWeight})`,
    ),
    // Price x quantity, rounded to the nearest yen.
    check("sale_items_total_check", sql`${table.lineTotal} = round(${table.unitPrice} * ${table.quantity})`),
  ],
).enableRLS();

// The parcels of a home delivery, one row per parcel as typed at the register: its type (cool, freeze or
// normal), its delivery fee and, for cool and freeze, the additional fee. Both fees are tax-included
// and taxed at the standard 10% rate with the rest of the sale. Append-only like the lines.
export const saleParcels = pgTable(
  "sale_parcels",
  {
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    kind: text("kind").notNull(),
    deliveryFee: integer("delivery_fee").notNull(),
    // Only a cool or freeze parcel has one.
    extraFee: integer("extra_fee"),
  },
  (table) => [
    primaryKey({ columns: [table.saleId, table.position] }),
    check("sale_parcels_kind_check", sql`${table.kind} in ('cool', 'freeze', 'normal')`),
    check("sale_parcels_delivery_fee_check", sql`${table.deliveryFee} > 0`),
    check(
      "sale_parcels_extra_fee_check",
      sql`(${table.kind} = 'normal' and ${table.extraFee} is null) or (${table.kind} in ('cool', 'freeze') and ${table.extraFee} is not null and ${table.extraFee} > 0)`,
    ),
  ],
).enableRLS();

// The discount of a sale, one row per tax rate that was discounted (8% and 10% are separate boxes at the
// register). `value` is what was typed (yen, or a whole percent) and `amount` the yen actually taken off
// that rate's products (the 10% discount also covers the delivery charges). Append-only like the lines.
export const saleDiscounts = pgTable(
  "sale_discounts",
  {
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    taxRateId: uuid("tax_rate_id")
      .notNull()
      .references(() => taxRates.id, { onDelete: "restrict" }),
    taxRatePercentage: numeric("tax_rate_percentage", { precision: 5, scale: 2 }).notNull(),
    type: text("type").notNull(),
    value: integer("value").notNull(),
    amount: integer("amount").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.saleId, table.taxRateId] }),
    check("sale_discounts_type_check", sql`${table.type} in ('amount', 'percent')`),
    check(
      "sale_discounts_consistent_check",
      sql`(${table.type} = 'amount' and ${table.value} > 0 and ${table.amount} = ${table.value})
        or (${table.type} = 'percent' and ${table.value} between 1 and 100 and ${table.amount} >= 0)`,
    ),
  ],
).enableRLS();

// The version of an order as it was before one change, with who changed it and when. Append-only.
export const saleRevisions = pgTable(
  "sale_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    // The revision number this snapshot was (0 for the order as first made).
    revision: integer("revision").notNull(),
    // Totals, discount, free reason, lines, charges and tax lines of that version.
    snapshot: jsonb("snapshot").notNull(),
    editedBy: uuid("edited_by")
      .notNull()
      .references(() => userProfiles.id, { onDelete: "restrict" }),
    editedAt: timestamp("edited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("sale_revisions_sale_revision_idx").on(table.saleId, table.revision)],
).enableRLS();

// The tax shown on the receipt, one row per tax rate. `taxableIncl` is what that rate
// covers after the discount, tax included; the tax is extracted from it once per rate.
export const saleTaxLines = pgTable(
  "sale_tax_lines",
  {
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    taxRateId: uuid("tax_rate_id")
      .notNull()
      .references(() => taxRates.id, { onDelete: "restrict" }),
    taxRatePercentage: numeric("tax_rate_percentage", { precision: 5, scale: 2 }).notNull(),
    taxableIncl: integer("taxable_incl").notNull(),
    taxAmount: integer("tax_amount").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.saleId, table.taxRateId] }),
    check("sale_tax_lines_amount_check", sql`${table.taxableIncl} >= 0 and ${table.taxAmount} >= 0 and ${table.taxAmount} <= ${table.taxableIncl}`),
  ],
).enableRLS();

// Delivery charges on a sale (shipping, cool delivery, cash-on-delivery fee). Typed in at
// the register, tax-included, never touching stock; their tax is worked out with the
// products' tax, per rate, on the whole receipt.
export const saleFees = pgTable(
  "sale_fees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    code: text("code").notNull(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    amount: integer("amount").notNull(),
    taxRateId: uuid("tax_rate_id")
      .notNull()
      .references(() => taxRates.id, { onDelete: "restrict" }),
    taxRatePercentage: numeric("tax_rate_percentage", { precision: 5, scale: 2 }).notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    uniqueIndex("sale_fees_sale_code_idx").on(table.saleId, table.code),
    check("sale_fees_code_check", sql`${table.code} in ('shipping', 'cool', 'cod')`),
    check("sale_fees_amount_check", sql`${table.amount} > 0`),
  ],
).enableRLS();

export type Sale = typeof sales.$inferSelect;
export type SaleFee = typeof saleFees.$inferSelect;
export type SaleDiscount = typeof saleDiscounts.$inferSelect;
export type SaleParcel = typeof saleParcels.$inferSelect;
export type SaleItem = typeof saleItems.$inferSelect;
export type SaleTaxLine = typeof saleTaxLines.$inferSelect;
