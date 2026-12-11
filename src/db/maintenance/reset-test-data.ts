// One-time clean-up of the data made while testing, before real use. NOT part of the app:
// run it by hand with `npm run db:reset-test-data` (see the README). It is the only place
// that lifts the database protections on sales, stock history and the audit log, and it does
// so inside one transaction that is rolled back if anything looks wrong.
//
// No imports from the app on purpose: it takes a way to run SQL, so it can be tested
// against a throw-away database and used by the command-line script.

export type Row = Record<string, unknown>;
export type Runner = { query: (sql: string) => Promise<Row[]> };

export type ProductsMode = "keep" | "zero" | "delete";
export type ResetOptions = {
  // keep: keep products and their stock (the history restarts with an "Opening stock" entry);
  // zero: keep products, set every stock to 0; delete: delete the products too.
  products: ProductsMode;
  customers: "keep" | "delete";
};

// Tables with the protection triggers (append-only / never deleted).
const PROTECTED = ["audit_logs", "stock_movements", "sales", "sale_items", "sale_tax_lines", "sale_fees"];

// Always removed: everything a sale or a stock movement left behind.
const ALWAYS_CLEARED = ["sale_items", "sale_fees", "sale_tax_lines", "sales", "receipt_counters", "stock_movements", "audit_logs"];

// Never touched: who can log in, what they may do, and the shop's own settings.
const KEPT = ["user_profiles", "roles", "permissions", "role_permissions", "tax_rates", "customer_groups", "categories", "store_settings"];

const count = async (run: Runner, table: string) =>
  Number((await run.query(`select count(*)::int as n from "${table}"`))[0].n);

export type Counts = Record<string, number>;

// How many rows each table has right now (nothing is changed).
export async function describeData(run: Runner): Promise<{ cleared: Counts; products: Counts; customers: Counts; kept: Counts }> {
  const of = async (tables: string[]) => Object.fromEntries(await Promise.all(tables.map(async (table) => [table, await count(run, table)])));
  return {
    cleared: await of(ALWAYS_CLEARED),
    products: await of(["products", "product_group_prices"]),
    customers: await of(["customers"]),
    kept: await of(KEPT),
  };
}

export type ResetResult = { before: Awaited<ReturnType<typeof describeData>>; after: Awaited<ReturnType<typeof describeData>> };

// Does the clean-up in one transaction. Throws (after rolling back) if anything is off, and
// then nothing has changed.
export async function resetTestData(run: Runner, options: ResetOptions): Promise<ResetResult> {
  const before = await describeData(run);
  await run.query("begin");
  try {
    if (options.products === "keep") {
      const owners = await run.query(
        `select up.id from user_profiles up join roles r on r.id = up.role_id where r.code = 'owner' order by up.created_at limit 1`,
      );
      if (owners.length === 0) throw new Error("No Owner account found; the Opening stock entries need one");
    }

    for (const table of PROTECTED) await run.query(`alter table "${table}" disable trigger user`);

    for (const table of ALWAYS_CLEARED.filter((name) => name !== "audit_logs")) await run.query(`delete from "${table}"`);

    if (options.products === "delete") {
      await run.query(`delete from product_group_prices`);
      await run.query(`delete from products`);
    } else if (options.products === "zero") {
      await run.query(`update products set stock_quantity = 0`);
    } else {
      // The stock stays, and its history starts again with what is on the shelf now.
      await run.query(
        `insert into stock_movements (product_id, quantity_change, quantity_after, reason, note, created_by)
         select p.id, p.stock_quantity, p.stock_quantity, 'stock_in', 'Opening stock after data reset',
                (select up.id from user_profiles up join roles r on r.id = up.role_id where r.code = 'owner' order by up.created_at limit 1)
         from products p where p.stock_quantity > 0`,
      );
    }
    if (options.customers === "delete") await run.query(`delete from customers`);
    await run.query(`delete from audit_logs`);

    for (const table of PROTECTED) await run.query(`alter table "${table}" enable trigger user`);

    // Check the result before it is made permanent.
    const after = await describeData(run);
    const problems: string[] = [];
    for (const table of ["sale_items", "sale_fees", "sale_tax_lines", "sales", "receipt_counters", "audit_logs"]) {
      if (after.cleared[table] !== 0) problems.push(`${table} still has rows`);
    }
    if (after.cleared.stock_movements !== (options.products === "keep" ? Number((await run.query(`select count(*)::int n from products where stock_quantity > 0`))[0].n) : 0)) {
      problems.push("stock_movements is not as expected");
    }
    if (options.products === "delete" && (after.products.products !== 0 || after.products.product_group_prices !== 0)) problems.push("products still has rows");
    if (options.products !== "delete" && after.products.products !== before.products.products) problems.push("products changed");
    if (options.products === "zero" && Number((await run.query(`select count(*)::int n from products where stock_quantity <> 0`))[0].n) !== 0) problems.push("stock is not 0");
    if (options.customers === "delete" ? after.customers.customers !== 0 : after.customers.customers !== before.customers.customers) problems.push("customers not as expected");
    for (const table of KEPT) {
      if (after.kept[table] !== before.kept[table]) problems.push(`${table} changed`);
    }
    // The protections must be back on: a delete on the audit log has to fail again.
    const disabled = await run.query(
      `select count(*)::int n from pg_trigger t join pg_class c on c.oid = t.tgrelid
       where not t.tgisinternal and t.tgenabled = 'D' and c.relname = any(array[${PROTECTED.map((name) => `'${name}'`).join(",")}])`,
    );
    if (Number(disabled[0].n) !== 0) problems.push("the protection triggers are not all back on");
    if (problems.length > 0) throw new Error(`Safety check failed, nothing was changed: ${problems.join("; ")}`);

    await run.query("commit");
    return { before, after };
  } catch (error) {
    await run.query("rollback");
    throw error;
  }
}
