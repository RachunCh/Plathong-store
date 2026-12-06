import { Client } from "pg";
import { dbFromClient } from "./postgres";
import type { Db } from "./seed-base";

// The test PostgreSQL started by tests/integration/global-setup.ts.
const ADMIN_URL = "postgres://postgres:postgres@127.0.0.1:54331/postgres?sslmode=disable";
let counter = 0;

// Runs `body` against a brand-new empty database (for testing migrations from
// scratch) and removes it afterwards.
export async function withFreshDatabase(body: (db: Db) => Promise<void>): Promise<void> {
  const name = `fresh_${process.pid}_${++counter}`;
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    const client = new Client({ connectionString: ADMIN_URL.replace("/postgres?", `/${name}?`) });
    await client.connect();
    try {
      await body(dbFromClient(client));
    } finally {
      await client.end();
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    }
  } finally {
    await admin.end();
  }
}
