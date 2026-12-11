import { describe, expect, it } from "vitest";
import { describeData, resetTestData, type ResetOptions } from "@/db/maintenance/reset-test-data";
import { withFreshDatabase } from "../support/fresh-db";
import { applyMigrations, seedBase, type Db } from "../support/seed-base";

const run = (db: Db) => ({ query: (sql: string) => db.query(sql) });
const n = async (db: Db, table: string) => Number((await db.query(`select count(*)::int n from "${table}"`))[0].n);

// A database that looks like one that has been tested for a while: users, products with stock,
// customers, sales (pickup and delivery), stock history and audit entries.
async function testedShop(db: Db) {
  await applyMigrations(db);
  await seedBase(db);
  await db.exec(`
    insert into auth.users (id, email) values
      ('00000000-0000-4000-8000-000000000001', 'owner@x.test'), ('00000000-0000-4000-8000-000000000002', 'staff@x.test');
    insert into user_profiles (id, display_name, preferred_language, role_id) values
      ('00000000-0000-4000-8000-000000000001', 'Owner', 'th', (select id from roles where code = 'owner')),
      ('00000000-0000-4000-8000-000000000002', 'Staff', 'th', (select id from roles where code = 'staff'));
    insert into categories (name_th, name_ja, sort_order) values ('ผัก', '野菜', 1);
    insert into customer_groups (name) values ('Member');
    insert into customers (name, customer_group_id) values ('Test customer', (select id from customer_groups));
    insert into products (sku, name_th, name_ja, tax_rate_id, standard_price, stock_quantity, category_id)
      select 'P-1', 'a', 'a', (select id from tax_rates where rate_percentage = 8), 100, 7, (select id from categories)
      union all select 'P-2', 'b', 'b', (select id from tax_rates where rate_percentage = 8), 200, 0, null;
    insert into product_group_prices (product_id, customer_group_id, price)
      values ((select id from products where sku = 'P-1'), (select id from customer_groups), 90);
    insert into stock_movements (product_id, quantity_change, quantity_after, reason, created_by)
      values ((select id from products where sku = 'P-1'), 10, 10, 'stock_in', '00000000-0000-4000-8000-000000000002');
    insert into receipt_counters (year, last_number) values (2026, 2);
    insert into sales (receipt_number, subtotal, total, payment_method, cash_received, change_given, created_by)
      values ('2026-000001', 300, 300, 'cash', 300, 0, '00000000-0000-4000-8000-000000000002');
    insert into sales (receipt_number, subtotal, total, payment_method, fulfillment, delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, delivery_status, created_by)
      values ('2026-000002', 200, 200, 'bank_transfer', 'delivery', 'N', '0436231542', '290-0051', 'A', 'yamato', 'preparing', '00000000-0000-4000-8000-000000000002');
    insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
      select s.id, (select id from products where sku = 'P-1'), 'P-1', 'a', 'a', 3, 100, 'standard', 300, (select id from tax_rates where rate_percentage = 8), 8, 1
      from sales s where receipt_number = '2026-000001';
    insert into sale_tax_lines (sale_id, tax_rate_id, tax_rate_percentage, taxable_incl, tax_amount)
      select s.id, (select id from tax_rates where rate_percentage = 8), 8, 300, 22 from sales s where receipt_number = '2026-000001';
    insert into sale_fees (sale_id, code, name_th, name_ja, amount, tax_rate_id, tax_rate_percentage, position)
      select s.id, 'shipping', 'x', 'x', 200, (select id from tax_rates where rate_percentage = 8), 8, 1 from sales s where receipt_number = '2026-000002';
    insert into audit_logs (action, entity_type, actor_id) values ('product.create', 'product', '00000000-0000-4000-8000-000000000001'), ('sale.create', 'sale', '00000000-0000-4000-8000-000000000002');
  `);
}

const all: ResetOptions = { products: "zero", customers: "delete" };

describe("cleaning test data before real use", () => {
  it("a dry look changes nothing and counts what is there", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      const counts = await describeData(run(db));
      expect(counts.cleared).toMatchObject({ sales: 2, sale_items: 1, sale_fees: 1, sale_tax_lines: 1, receipt_counters: 1, stock_movements: 1, audit_logs: 2 });
      expect(counts.products).toEqual({ products: 2, product_group_prices: 1 });
      expect(counts.customers).toEqual({ customers: 1 });
      expect(counts.kept).toMatchObject({ user_profiles: 2, customer_groups: 1, categories: 1, store_settings: 1 });
      expect(await n(db, "sales")).toBe(2);
    });
  });

  it("clears sales, receipt numbers, stock history and the audit log, and deletes customers; users, roles, tax rates, groups, categories and store details stay", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      const result = await resetTestData(run(db), all);
      for (const table of ["sales", "sale_items", "sale_fees", "sale_tax_lines", "receipt_counters", "stock_movements", "audit_logs", "customers"]) {
        expect(await n(db, table), table).toBe(0);
      }
      expect(result.after.kept).toEqual(result.before.kept);
      expect(await n(db, "user_profiles")).toBe(2);
      expect(await n(db, "tax_rates")).toBe(2);
      expect(await n(db, "store_settings")).toBe(1);
      expect((await db.query("select t_number from store_settings"))[0].t_number).toBe("T9040001055774");
    });
  });

  it("products=zero keeps the products and sets every stock to 0", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      await resetTestData(run(db), { products: "zero", customers: "delete" });
      expect(await db.query("select sku, stock_quantity::float s from products order by sku")).toEqual([{ sku: "P-1", s: 0 }, { sku: "P-2", s: 0 }]);
      expect(await n(db, "product_group_prices")).toBe(1);
      expect(await n(db, "stock_movements")).toBe(0);
    });
  });

  it("products=keep keeps the stock, and its history starts again with an 'Opening stock' entry made by the Owner", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      await resetTestData(run(db), { products: "keep", customers: "delete" });
      expect(await db.query("select sku, stock_quantity::float s from products order by sku")).toEqual([{ sku: "P-1", s: 7 }, { sku: "P-2", s: 0 }]);
      expect(await db.query("select p.sku, m.reason, m.quantity_change::float c, m.quantity_after::float a, m.note, u.display_name who from stock_movements m join products p on p.id = m.product_id join user_profiles u on u.id = m.created_by")).toEqual([
        { sku: "P-1", reason: "stock_in", c: 7, a: 7, note: "Opening stock after data reset", who: "Owner" },
      ]);
    });
  });

  it("products=delete removes the products and their special prices too; categories and groups stay", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      await resetTestData(run(db), { products: "delete", customers: "delete" });
      expect(await n(db, "products")).toBe(0);
      expect(await n(db, "product_group_prices")).toBe(0);
      expect(await n(db, "categories")).toBe(1);
      expect(await n(db, "customer_groups")).toBe(1);
    });
  });

  it("customers can be kept", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      await resetTestData(run(db), { products: "zero", customers: "keep" });
      expect(await n(db, "customers")).toBe(1);
      expect(await n(db, "sales")).toBe(0);
    });
  });

  it("the protections are back on afterwards: sales, stock history and the audit log can't be deleted or edited again", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      await resetTestData(run(db), { products: "keep", customers: "delete" });
      await db.exec(`insert into audit_logs (action, entity_type) values ('x', 'y');
        insert into sales (receipt_number, subtotal, total, payment_method, created_by)
        values ('2026-000001', 100, 100, 'bank_transfer', '00000000-0000-4000-8000-000000000001')`);
      await expect(db.exec("delete from audit_logs")).rejects.toThrow();
      await expect(db.exec("update audit_logs set action = 'z'")).rejects.toThrow();
      await expect(db.exec("delete from stock_movements")).rejects.toThrow();
      await expect(db.exec("delete from sales")).rejects.toThrow();
      await expect(db.exec("update sales set total = 1")).rejects.toThrow();
      // And receipt numbers start again: the counter table is empty, so the next sale is number 1.
      expect(await n(db, "receipt_counters")).toBe(0);
    });
  });

  it("is all or nothing: if anything fails, nothing at all is removed and the protections stay on", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      await db.exec("update user_profiles set role_id = (select id from roles where code = 'staff')"); // no Owner left
      await expect(resetTestData(run(db), { products: "keep", customers: "delete" })).rejects.toThrow(/No Owner/);
      expect(await n(db, "sales")).toBe(2);
      expect(await n(db, "audit_logs")).toBe(2);
      expect(await n(db, "customers")).toBe(1);
      await expect(db.exec("delete from audit_logs")).rejects.toThrow();
    });
  });

  it("a failure half-way (here: a blocker added to the data) rolls everything back", async () => {
    await withFreshDatabase(async (db) => {
      await testedShop(db);
      // A table that refers to customers and is not known to the script: deleting customers must fail,
      // and the sales already deleted before that point must come back.
      await db.exec(`create table customer_notes (id serial primary key, customer_id uuid not null references customers(id));
        insert into customer_notes (customer_id) select id from customers`);
      await expect(resetTestData(run(db), all)).rejects.toThrow();
      expect(await n(db, "sales")).toBe(2);
      expect(await n(db, "stock_movements")).toBe(1);
      expect(await n(db, "audit_logs")).toBe(2);
      await expect(db.exec("delete from audit_logs")).rejects.toThrow();
    });
  });
});
