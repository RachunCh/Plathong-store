import { spawnSync } from "node:child_process";
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { dbFromClient } from "../support/postgres";
import { applyMigrations, seedBase } from "../support/seed-base";

// The test PostgreSQL started by tests/integration/global-setup.ts.
const BASE = "postgres://postgres:postgres@127.0.0.1:54331";

async function withDatabase(body: (url: string, client: Client) => Promise<void>) {
  const name = `cli_${process.pid}_${Date.now()}`;
  const admin = new Client({ connectionString: `${BASE}/postgres?sslmode=disable` });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = `${BASE}/${name}?sslmode=disable`;
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      const db = dbFromClient(client);
      await applyMigrations(db);
      await seedBase(db);
      await db.exec(`
        insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'o@x.test'), ('00000000-0000-4000-8000-000000000002', 'staff@x.test');
        insert into user_profiles (id, display_name, preferred_language, role_id) values
          ('00000000-0000-4000-8000-000000000001', 'Owner', 'th', (select id from roles where code = 'owner')),
          ('00000000-0000-4000-8000-000000000002', 'Staff One', 'th', (select id from roles where code = 'staff'));
        insert into sales (receipt_number, subtotal, total, payment_method, created_by) values ('2026-000001', 100, 100, 'bank_transfer', '00000000-0000-4000-8000-000000000001');
        insert into audit_logs (action, entity_type) values ('sale.create', 'sale');
        insert into customer_groups (name) values ('G');
        insert into customers (name, customer_group_id) values ('C', (select id from customer_groups));`);
      await body(url, client);
    } finally {
      await client.end();
    }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.end();
  }
}

const cli = (url: string, ...args: string[]) =>
  spawnSync("npx", ["tsx", "src/db/maintenance/reset-test-data-cli.ts", ...args], {
    env: { ...process.env, DATABASE_URL: url },
    encoding: "utf8",
    timeout: 60_000,
  });

const count = async (client: Client, table: string) => Number((await client.query(`select count(*)::int n from ${table}`)).rows[0].n);

describe("the db:reset-test-data command", () => {
  it("needs --products, and says what the choices are; nothing is changed", async () => {
    await withDatabase(async (url, client) => {
      const result = cli(url);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("--products=");
      expect(result.stderr).toContain("keep");
      expect(await count(client, "sales")).toBe(1);
    });
  });

  it("is a dry run unless --confirm is the database host: it lists what would go and changes nothing, and never prints the password", async () => {
    await withDatabase(async (url, client) => {
      for (const args of [["--products=zero"], ["--products=zero", "--confirm=wrong-host"], ["--products=zero", "--confirm=yes"]]) {
        const result = cli(url, ...args);
        expect(result.status, args.join(" ")).toBe(0);
        expect(result.stdout).toContain("DRY RUN");
        expect(result.stdout).toContain("on 127.0.0.1");
        expect(result.stdout).toContain("--confirm=127.0.0.1");
        expect(result.stdout).toMatch(/sales\s+1/);
        expect(result.stdout + result.stderr).not.toContain("postgres:postgres");
        expect(await count(client, "sales")).toBe(1);
        expect(await count(client, "audit_logs")).toBe(1);
      }
    });
  });

  it("with the right host it does the clean-up, and customers can be kept", async () => {
    await withDatabase(async (url, client) => {
      const result = cli(url, "--products=zero", "--keep-customers", "--confirm=127.0.0.1");
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Done.");
      expect(await count(client, "sales")).toBe(0);
      expect(await count(client, "audit_logs")).toBe(0);
      expect(await count(client, "customers")).toBe(1);
      expect(await count(client, "user_profiles")).toBe(2); // users are only deleted when asked
      await client.query("insert into audit_logs (action, entity_type) values ('x', 'y')");
      await expect(client.query("delete from audit_logs")).rejects.toThrow(); // protected again
    });
  });

  it("--delete-other-users: the dry run lists exactly who would be deleted for good, and nothing happens without the right host", async () => {
    await withDatabase(async (url, client) => {
      const result = cli(url, "--products=zero", "--delete-other-users=o@x.test");
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("DELETED FOR GOOD (1)");
      expect(result.stdout).toContain("staff@x.test");
      expect(result.stdout).toContain("Staff One (staff)");
      expect(result.stdout).toContain("The one user kept: o@x.test");
      expect(await count(client, "user_profiles")).toBe(2);
      expect(await count(client, "auth.users")).toBe(2);
    });
  });

  it("--delete-other-users needs an Owner's email; a wrong one, or none, stops before anything is changed", async () => {
    await withDatabase(async (url, client) => {
      for (const args of [["--delete-other-users"], ["--delete-other-users="], ["--delete-other-users=staff@x.test", "--confirm=127.0.0.1"], ["--delete-other-users=nobody@x.test", "--confirm=127.0.0.1"]]) {
        const result = cli(url, "--products=zero", ...args);
        expect(result.status, args.join(" ")).toBe(1);
        expect(await count(client, "user_profiles")).toBe(2);
        expect(await count(client, "sales")).toBe(1);
      }
    });
  });

  it("with the right host it deletes the other users and their logins, and keeps the Owner", async () => {
    await withDatabase(async (url, client) => {
      const result = cli(url, "--products=zero", "--delete-other-users=o@x.test", "--confirm=127.0.0.1");
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Done.");
      expect((await client.query("select u.email from user_profiles up join auth.users u on u.id = up.id")).rows).toEqual([{ email: "o@x.test" }]);
      expect(await count(client, "auth.users")).toBe(1);
      expect(await count(client, "sales")).toBe(0);
    });
  });
});
