import { beforeEach, describe, expect, it } from "vitest";
import { rows, run, resetDatabase } from "../support/db-helpers";
import { withFreshDatabase } from "../support/fresh-db";
import { addProduct, addUser, addGroup, roleId } from "../support/fixtures";
import {
  applyMigrationFile,
  applyMigrations,
  migrationFiles,
  seedBase,
} from "../support/seed-base";

async function fails(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern);
}

describe("migrations", () => {
  it("apply cleanly from nothing, in order", async () => {
    await withFreshDatabase(async (db) => {
      await applyMigrations(db);
      const tables = (await db.query("select tablename from pg_tables where schemaname='public' order by 1")).map((r) => r.tablename);
      expect(tables).toEqual(
        expect.arrayContaining([
          "audit_logs", "categories", "customer_groups", "customers", "permissions",
          "product_group_prices", "products", "role_permissions", "roles", "stock_movements",
          "tax_rates", "user_profiles",
        ]),
      );
    });
  });

  it("0010 makes the existing 8% rate the default on a database that already had rates", async () => {
    await withFreshDatabase(async (db) => {
      const tenFile = migrationFiles().find((f) => f.startsWith("0010"))!;
      await applyMigrations(db, { before: tenFile });
      await db.exec("insert into tax_rates (name_th,name_ja,rate_percentage) values ('ten','ten',10),('eight','eight',8)");
      await applyMigrationFile(db, tenFile);
      const result = await db.query("select rate_percentage::int r, is_default d from tax_rates order by 1");
      expect(result).toEqual([{ r: 8, d: true }, { r: 10, d: false }]);
    });
  });

  it("0012 keeps existing whole-number stock and history, and the append-only history still protects itself", async () => {
    await withFreshDatabase(async (db) => {
      const file = migrationFiles().find((f) => f.startsWith("0012"))!;
      await applyMigrations(db, { before: file });
      await db.exec(`
        insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'a@x.test');
        insert into roles (code,name_th,name_ja) values ('staff','a','b');
        insert into user_profiles (id, display_name, preferred_language, role_id)
          values ('00000000-0000-4000-8000-000000000001', 'A', 'th', (select id from roles));
        insert into tax_rates (name_th,name_ja,rate_percentage) values ('t','t',8);
        insert into products (sku,name_th,name_ja,tax_rate_id,standard_price,stock_quantity)
          values ('P-1','n','n',(select id from tax_rates),100,42);
        insert into stock_movements (product_id,quantity_change,quantity_after,reason,created_by)
          values ((select id from products),42,42,'stock_in','00000000-0000-4000-8000-000000000001');
      `);
      await applyMigrationFile(db, file);
      const product = await db.query("select stock_quantity::float s, sold_by_weight w from products");
      expect(product).toEqual([{ s: 42, w: false }]);
      const movement = await db.query("select quantity_change::float c, quantity_after::float a from stock_movements");
      expect(movement).toEqual([{ c: 42, a: 42 }]);
      await expect(db.exec("update stock_movements set quantity_change = 1")).rejects.toThrow(/append-only/);
    });
  });

  it("0014 keeps existing sales and customers: old sales become pickups and customers get an empty address", async () => {
    await withFreshDatabase(async (db) => {
      const file = migrationFiles().find((f) => f.startsWith("0014"))!;
      await applyMigrations(db, { before: file });
      await db.exec(`
        insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'a@x.test');
        insert into roles (code,name_th,name_ja) values ('staff','a','b');
        insert into user_profiles (id, display_name, preferred_language, role_id)
          values ('00000000-0000-4000-8000-000000000001', 'A', 'th', (select id from roles));
        insert into customer_groups (name) values ('G');
        insert into customers (name, customer_group_id) values ('Old customer', (select id from customer_groups));
        insert into sales (receipt_number, subtotal, total, payment_method, cash_received, change_given, created_by)
          values ('2026-000001', 500, 500, 'cash', 1000, 500, '00000000-0000-4000-8000-000000000001');
        insert into sales (receipt_number, subtotal, total, payment_method, created_by)
          values ('2026-000002', 300, 300, 'bank_transfer', '00000000-0000-4000-8000-000000000001');
      `);
      await applyMigrationFile(db, file);
      const sales = await db.query("select receipt_number, fulfillment, carrier, delivery_status, payment_method from sales order by 1");
      expect(sales).toEqual([
        { receipt_number: "2026-000001", fulfillment: "pickup", carrier: null, delivery_status: null, payment_method: "cash" },
        { receipt_number: "2026-000002", fulfillment: "pickup", carrier: null, delivery_status: null, payment_method: "bank_transfer" },
      ]);
      expect(await db.query("select postal_code, address from customers")).toEqual([{ postal_code: null, address: null }]);
      // The protections still hold on the old rows, and the new payment type is allowed.
      await expect(db.exec("update sales set total = 1")).rejects.toThrow();
      await expect(db.exec("delete from sales")).rejects.toThrow(/can not be deleted/);
      await db.exec(`insert into sales (receipt_number, subtotal, total, payment_method, fulfillment, delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, delivery_status, created_by)
        values ('2026-000003', 300, 300, 'cod', 'delivery', 'N', '0901234567', '290-0051', 'A', 'yamato', 'preparing', '00000000-0000-4000-8000-000000000001')`);
    });
  });

  it("0016 marks the lines of earlier weight sales, keeps all other lines, and the lines stay append-only", async () => {
    await withFreshDatabase(async (db) => {
      const file = migrationFiles().find((f) => f.startsWith("0016"))!;
      await applyMigrations(db, { before: file });
      await db.exec(`
        insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'a@x.test');
        insert into roles (code,name_th,name_ja) values ('staff','a','b');
        insert into user_profiles (id, display_name, preferred_language, role_id)
          values ('00000000-0000-4000-8000-000000000001', 'A', 'th', (select id from roles));
        insert into tax_rates (name_th,name_ja,rate_percentage) values ('t','t',8);
        insert into products (sku,name_th,name_ja,tax_rate_id,standard_price,stock_quantity,sold_by_weight)
          values ('VEG','n','n',(select id from tax_rates),200,10,true), ('BAG','n','n',(select id from tax_rates),110,10,false);
        insert into sales (receipt_number, subtotal, total, payment_method, created_by)
          values ('2026-000001', 197, 197, 'bank_transfer', '00000000-0000-4000-8000-000000000001');
        insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
          select (select id from sales), id, sku, 'n', 'n', case when sku = 'VEG' then 0.435 else 1 end,
                 case when sku = 'VEG' then 200 else 110 end, 'standard', case when sku = 'VEG' then 87 else 110 end,
                 tax_rate_id, 8, case when sku = 'VEG' then 1 else 2 end from products;
      `);
      await applyMigrationFile(db, file);
      expect(await db.query("select sku, sold_by_weight w, quantity::float q from sale_items order by sku")).toEqual([
        { sku: "BAG", w: false, q: 1 },
        { sku: "VEG", w: true, q: 0.435 },
      ]);
      await expect(db.exec("update sale_items set quantity = 2")).rejects.toThrow(/append-only|can not/);
      await expect(db.exec("delete from sale_items")).rejects.toThrow();
    });
  });

  it("0017 takes the audit log from the Admin role on an existing database, and nothing else from anyone", async () => {
    await withFreshDatabase(async (db) => {
      const file = migrationFiles().find((f) => f.startsWith("0017"))!;
      await applyMigrations(db, { before: file });
      await db.exec(`
        insert into roles (code,name_th,name_ja) values ('owner','a','b'), ('admin','a','b'), ('staff','a','b');
        insert into permissions (code,module,name_th,name_ja) values ('audit.view','audit','x','y'), ('sale.view','sale','x','y');
        insert into role_permissions (role_id, permission_id)
          select r.id, p.id from roles r cross join permissions p;`);
      await applyMigrationFile(db, file);
      const grantsOf = async (role: string) =>
        (await db.query(`select p.code from role_permissions rp join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id where r.code = '${role}' order by 1`)).map((row) => row.code);
      expect(await grantsOf("admin")).toEqual(["sale.view"]);
      expect(await grantsOf("owner")).toEqual(["audit.view", "sale.view"]);
      expect(await grantsOf("staff")).toEqual(["audit.view", "sale.view"]); // an Owner's own choice for Staff is left alone
    });
  });

  it("0006 gives Staff the customer.manage permission on an existing database", async () => {
    await withFreshDatabase(async (db) => {
      const file = migrationFiles().find((f) => f.startsWith("0006"))!;
      await applyMigrations(db, { before: file });
      await db.exec(`insert into roles (code,name_th,name_ja) values ('staff','a','b');
        insert into permissions (code,module,name_th,name_ja) values ('customer.manage','customer','x','y')`);
      await applyMigrationFile(db, file);
      await applyMigrationFile(db, file); // safe to run again
      const grants = await db.query("select count(*)::int c from role_permissions");
      expect(grants[0].c).toBe(1);
    });
  });
});

describe("seed data", () => {
  beforeEach(resetDatabase);

  const grants = async (role: string) =>
    (
      await rows<{ code: string }>(
        `select p.code from role_permissions rp join roles r on r.id = rp.role_id
         join permissions p on p.id = rp.permission_id where r.code = $1 order by 1`,
        [role],
      )
    ).map((r) => r.code);

  it("the Owner has every permission; the Admin lacks only role management, store settings, the audit log and the profit report", async () => {
    const all = (await rows<{ code: string }>("select code from permissions order by 1")).map((r) => r.code);
    expect(await grants("owner")).toEqual(all);
    expect(await grants("admin")).toEqual(all.filter((c) => !["role.manage", "settings.manage", "audit.view", "report.profit"].includes(c)));
  });

  it("Staff can sell and manage customers but never see or change prices, costs or settings", async () => {
    const staff = await grants("staff");
    expect(staff).toEqual(["customer.manage", "customer.view", "product.view", "sale.cancel", "sale.create", "sale.free", "sale.view"]);
    for (const forbidden of ["product.cost.view", "product.cost.edit", "product.price.edit", "inventory.adjust", "user.manage", "tax.manage"]) {
      expect(staff).not.toContain(forbidden);
    }
  });

  it("starts with the 8% food rate as the default and 10% as the other rate", async () => {
    const rates = await rows<{ r: number; d: boolean }>("select rate_percentage::int r, is_default d from tax_rates order by 1");
    expect(rates).toEqual([{ r: 8, d: true }, { r: 10, d: false }]);
  });

  it("can be seeded into a fresh database (the seed data matches the schema)", async () => {
    await withFreshDatabase(async (db) => {
      await applyMigrations(db);
      await expect(seedBase(db)).resolves.toBeUndefined();
    });
  });

  it("0015 gives a database the owner's confirmed store details, including the T-number", async () => {
    await withFreshDatabase(async (db) => {
      await applyMigrations(db);
      const [row] = await db.query("select id, company_name_ja, postal_code, phone, t_number from store_settings");
      expect(row).toEqual({
        id: 1, company_name_ja: "株式会社 プラトーン・アジアンフード", postal_code: "290-0051", phone: "0436-23-1542", t_number: "T9040001055774",
      });
    });
  });
});

describe("database rules", () => {
  beforeEach(resetDatabase);

  it("stock history cannot be edited or deleted", async () => {
    const { id: userId } = await addUser();
    const productId = await addProduct({ stock: 5 });
    await run(
      "insert into stock_movements (product_id, quantity_change, quantity_after, reason, created_by) values ($1, 5, 5, 'stock_in', $2)",
      [productId, userId],
    );
    await fails(run("update stock_movements set quantity_change = 99"), /append-only/);
    await fails(run("delete from stock_movements"), /append-only/);
    await fails(run("truncate stock_movements"), /append-only/);
  });

  it("the audit log cannot be edited or deleted", async () => {
    await run("insert into audit_logs (action, entity_type) values ('x', 'y')");
    await fails(run("update audit_logs set action = 'z'"), /append-only|immutable|not allowed/i);
    await fails(run("delete from audit_logs"), /append-only|immutable|not allowed/i);
  });

  it("stock can never be negative, a movement can't be zero, and an adjustment needs a note", async () => {
    const { id: userId } = await addUser();
    const productId = await addProduct();
    await fails(run("update products set stock_quantity = -1 where id = $1", [productId]), /products_stock_quantity_check/);
    const insert = (change: number, after: number, reason: string, note: string | null) =>
      run(
        "insert into stock_movements (product_id, quantity_change, quantity_after, reason, note, created_by) values ($1,$2,$3,$4,$5,$6)",
        [productId, change, after, reason, note, userId],
      );
    await fails(insert(0, 0, "stock_in", null), /stock_movements_change_check/);
    await fails(insert(-5, -1, "sale", null), /stock_movements_after_check/);
    await fails(insert(1, 1, "adjustment", "   "), /stock_movements_adjustment_note_check/);
    await fails(insert(1, 1, "gift", null), /stock_movements_reason_check/);
  });

  it("a selling price is always above 0 and a cost price is never negative (null is fine)", async () => {
    await fails(addProduct({ price: 0 }), /products_standard_price_check/);
    await fails(addProduct({ cost: -1 }), /products_cost_price_check/);
    await expect(addProduct({ cost: 0 })).resolves.toBeTruthy();
    await expect(addProduct({ cost: null })).resolves.toBeTruthy();
  });

  it("SKU and barcode are unique", async () => {
    await addProduct({ sku: "DUP", barcode: "123" });
    await fails(addProduct({ sku: "DUP" }), /duplicate key/);
    await fails(addProduct({ barcode: "123" }), /duplicate key/);
  });

  it("only one tax rate can be the default, and it must be active", async () => {
    await fails(run("update tax_rates set is_default = true where rate_percentage = 10"), /tax_rates_one_default_idx|duplicate key/);
    await run("update tax_rates set is_default = false");
    await fails(
      run("update tax_rates set is_active = false, is_default = true where rate_percentage = 10"),
      /tax_rates_default_active_check/,
    );
  });

  it("customer groups have unique names ignoring case, and a group with customers can't be deleted", async () => {
    const group = await addGroup("VIP");
    await fails(addGroup("vip"), /duplicate key/);
    await run("insert into customers (name, customer_group_id) values ('A', $1)", [group]);
    await fails(run("delete from customer_groups where id = $1", [group]), /foreign key/);
  });

  it("two customers can both have no phone, but a phone number is unique", async () => {
    const group = await addGroup("G");
    await run("insert into customers (name, customer_group_id) values ('A', $1), ('B', $1)", [group]);
    await run("insert into customers (name, phone, customer_group_id) values ('C', '0901', $1)", [group]);
    await fails(run("insert into customers (name, phone, customer_group_id) values ('D', '0901', $1)", [group]), /duplicate key/);
  });

  it("a user profile needs a real login account and can't be deleted while it exists", async () => {
    await fails(
      run("insert into user_profiles (id, display_name, role_id) values ($1, 'x', $2)", ["99999999-9999-4999-8999-999999999999", await roleId("staff")]),
      /foreign key/,
    );
    const { id } = await addUser();
    await fails(run("delete from auth.users where id = $1", [id]), /foreign key/);
  });

  it("a deactivated profile must record when (and an active one must not)", async () => {
    const { id } = await addUser();
    await fails(run("update user_profiles set is_active = false where id = $1", [id]), /deactivated_consistency/);
    await fails(run("update user_profiles set deactivated_at = now() where id = $1", [id]), /deactivated_consistency/);
  });
});
