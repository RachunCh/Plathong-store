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
  // The email of the one active Owner to keep: every other user (their profile AND their login)
  // is deleted for good. Leave out to keep all users.
  deleteUsersExcept?: string;
};

// Tables with the protection triggers (append-only / never deleted).
const PROTECTED = ["audit_logs", "stock_movements", "sales", "sale_items", "sale_tax_lines", "sale_fees", "sale_discounts", "sale_parcels", "sale_revisions"];

// Always removed: everything a sale or a stock movement left behind.
const ALWAYS_CLEARED = ["sale_items", "sale_fees", "sale_tax_lines", "sale_discounts", "sale_parcels", "sale_revisions", "sales", "receipt_counters", "stock_movements", "audit_logs"];

// Never touched: who can log in, what they may do, and the shop's own settings.
const KEPT = ["user_profiles", "roles", "permissions", "role_permissions", "tax_rates", "customer_groups", "categories", "store_settings"];

const count = async (run: Runner, table: string) =>
  Number((await run.query(`select count(*)::int as n from "${table}"`))[0].n);

export type Counts = Record<string, number>;

// Emails go into SQL text (the runner has no parameters), so only plain ones are accepted.
const SAFE_EMAIL = /^[^\s'";\\]+@[^\s'";\\]+$/;
const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

export type UserRow = { id: string; email: string; name: string; role: string; active: boolean };

export async function listUsers(run: Runner): Promise<UserRow[]> {
  const found = await run.query(
    `select up.id, u.email, up.display_name as name, r.code as role, up.is_active as active
     from user_profiles up join auth.users u on u.id = up.id join roles r on r.id = up.role_id
     order by u.email`,
  );
  return found.map((row) => ({ id: String(row.id), email: String(row.email), name: String(row.name), role: String(row.role), active: Boolean(row.active) }));
}

// The user to keep: it must exist, be an Owner and be active, so the shop is never left
// without someone who can log in and manage it.
export async function findKeeper(run: Runner, email: string): Promise<UserRow> {
  if (!SAFE_EMAIL.test(email)) throw new Error(`"${email}" is not a plain email address`);
  const keeper = (await listUsers(run)).find((user) => user.email.toLowerCase() === email.toLowerCase());
  if (!keeper) throw new Error(`No user with the email ${email}`);
  if (keeper.role !== "owner") throw new Error(`${email} is not an Owner; the user you keep must be an Owner`);
  if (!keeper.active) throw new Error(`${email} is deactivated; the user you keep must be active`);
  return keeper;
}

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
    // Who made the "Opening stock" entries: the Owner kept, else the first Owner.
    let ownerId: string | null = null;
    const keeper = options.deleteUsersExcept ? await findKeeper(run, options.deleteUsersExcept) : null;
    if (keeper) ownerId = keeper.id;
    else {
      const owners = await run.query(
        `select up.id from user_profiles up join roles r on r.id = up.role_id where r.code = 'owner' order by up.created_at limit 1`,
      );
      ownerId = owners.length > 0 ? String(owners[0].id) : null;
    }
    if (options.products === "keep" && !ownerId) throw new Error("No Owner account found; the Opening stock entries need one");

    for (const table of PROTECTED) await run.query(`alter table "${table}" disable trigger user`);

    for (const table of ALWAYS_CLEARED.filter((name) => name !== "audit_logs")) await run.query(`delete from "${table}"`);

    if (options.products === "delete") {
      await run.query(`delete from product_group_prices`);
      // A set holds products (its items are removed with it), so it goes before them.
      await run.query(`delete from product_sets`);
      await run.query(`delete from products`);
    } else if (options.products === "zero") {
      await run.query(`update products set stock_quantity = 0`);
    } else {
      // The stock stays, and its history starts again with what is on the shelf now.
      await run.query(
        `insert into stock_movements (product_id, quantity_change, quantity_after, reason, note, created_by)
         select p.id, p.stock_quantity, p.stock_quantity, 'stock_in', 'Opening stock after data reset',
                ${quote(ownerId!)}::uuid
         from products p where p.stock_quantity > 0`,
      );
    }
    if (options.customers === "delete") await run.query(`delete from customers`);
    await run.query(`delete from audit_logs`);

    // Nothing points at the other users any more, so they can go: first their profiles, then
    // their logins (auth.users).
    if (keeper) {
      await run.query(`delete from user_profiles where id <> ${quote(keeper.id)}::uuid`);
      await run.query(`delete from auth.users where id <> ${quote(keeper.id)}::uuid`);
    }

    for (const table of PROTECTED) await run.query(`alter table "${table}" enable trigger user`);

    // Check the result before it is made permanent.
    const after = await describeData(run);
    const problems: string[] = [];
    for (const table of ["sale_items", "sale_fees", "sale_tax_lines", "sale_discounts", "sale_parcels", "sale_revisions", "sales", "receipt_counters", "audit_logs"]) {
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
      if (table === "user_profiles" && keeper) continue;
      if (after.kept[table] !== before.kept[table]) problems.push(`${table} changed`);
    }
    if (keeper) {
      const left = await listUsers(run);
      if (left.length !== 1 || left[0].id !== keeper.id) problems.push("the users left are not just the one to keep");
      if (Number((await run.query(`select count(*)::int n from auth.users`))[0].n) !== 1) problems.push("logins other than the one to keep are left");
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
