import fs from "node:fs";
import path from "node:path";
import { PERMISSIONS, ROLES } from "../../src/db/seed/access-data";
import { DEFAULT_PACK_NAMES, DEFAULT_TAX_RATES } from "../../src/db/seed/catalog-data";
import { DEFAULT_STORE_SETTINGS as STORE } from "../../src/db/seed/settings-data";

// A tiny database interface so the same helpers work against a plain `pg` client
// (the setup code and end-to-end services) and the app's own postgres.js client
// (the database tests).
export type Db = {
  exec: (sql: string) => Promise<unknown>;
  query: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
};

export const MIGRATIONS_DIR = path.resolve(__dirname, "../../drizzle");

// Stand-ins for the Supabase pieces the migrations refer to.
const SUPABASE_PREAMBLE = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
`;

export function migrationFiles(): string[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

// Applies the real migration files (the same ones `npm run db:migrate` runs).
export async function applyMigrations(
  db: Db,
  options: { before?: string } = {},
): Promise<void> {
  await db.exec(SUPABASE_PREAMBLE);
  for (const file of migrationFiles()) {
    if (options.before && file >= options.before) break;
    await applyMigrationFile(db, file);
  }
}

export async function applyMigrationFile(db: Db, file: string): Promise<void> {
  const sqlText = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
  for (const statement of sqlText.split("--> statement-breakpoint")) {
    if (statement.trim()) await db.exec(statement);
  }
}

// The same data `npm run db:seed` writes (permissions, roles, role grants, tax rates).
export async function seedBase(db: Db): Promise<void> {
  for (const permission of PERMISSIONS) {
    await db.query(
      "insert into permissions (code, module, name_th, name_ja) values ($1,$2,$3,$4)",
      [permission.code, permission.module, permission.nameTh, permission.nameJa],
    );
  }
  for (const role of ROLES) {
    const [row] = await db.query(
      "insert into roles (code, name_th, name_ja, description, is_system) values ($1,$2,$3,$4,true) returning id",
      [role.code, role.nameTh, role.nameJa, role.description],
    );
    for (const code of role.permissions) {
      await db.query(
        "insert into role_permissions (role_id, permission_id) select $1, id from permissions where code = $2",
        [row.id, code],
      );
    }
  }
  for (const rate of DEFAULT_TAX_RATES) {
    await db.query(
      "insert into tax_rates (name_th, name_ja, rate_percentage, is_default) values ($1,$2,$3,$4)",
      [rate.nameTh, rate.nameJa, rate.ratePercentage, rate.isDefault],
    );
  }
  // The migration writes these on a real database (so a fresh one already has them); the tests' reset empties them.
  for (const [index, pack] of DEFAULT_PACK_NAMES.entries()) {
    await db.query("insert into pack_names (name_th, name_ja, sort_order) values ($1,$2,$3) on conflict do nothing", [pack.nameTh, pack.nameJa, index + 1]);
  }
  // The migration writes this row on a real database; the tests' reset empties it.
  await db.query(
    `insert into store_settings (id, company_name_ja, company_name_en, postal_code, address_ja, address_en, phone, email, t_number)
     values (1,$1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do nothing`,
    [STORE.companyNameJa, STORE.companyNameEn, STORE.postalCode, STORE.addressJa, STORE.addressEn, STORE.phone, STORE.email, STORE.tNumber],
  );
}

// Empties every table (including the append-only ones, whose protection triggers
// are switched off just for the truncate) and seeds the base data again.
export async function resetAndSeed(db: Db): Promise<void> {
  const tables = (
    await db.query(
      "select tablename from pg_tables where schemaname = 'public' order by 1",
    )
  ).map((row) => `"public"."${row.tablename}"`);
  await db.exec(`
    ALTER TABLE "public"."stock_movements" DISABLE TRIGGER USER;
    ALTER TABLE "public"."audit_logs" DISABLE TRIGGER USER;
    TRUNCATE ${tables.join(", ")}, "auth"."users" CASCADE;
    ALTER TABLE "public"."stock_movements" ENABLE TRIGGER USER;
    ALTER TABLE "public"."audit_logs" ENABLE TRIGGER USER;
  `);
  await seedBase(db);
}
