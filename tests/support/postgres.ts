import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client, Pool } from "pg";
import type { Db } from "./seed-base";

// A real PostgreSQL (the same engine as production) started from the npm package
// `embedded-postgres`, in a temporary folder, on a local port. It is removed when
// the tests end. Nothing here can reach a real database.
export type TestPostgres = {
  port: number;
  url: (database: string) => string;
  // Connected to the default "postgres" database, for creating/dropping databases.
  admin: Client;
  stop: () => Promise<void>;
};

export async function startPostgres(port: number): Promise<TestPostgres> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plathong-test-pg-"));
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: "postgres",
    port,
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await server.initialise();
  await server.start();

  const admin = new Client({ connectionString: urlFor(port, "postgres") });
  await admin.connect();

  return {
    port,
    url: (database) => urlFor(port, database),
    admin,
    stop: async () => {
      await admin.end().catch(() => undefined);
      await server.stop().catch(() => undefined);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function urlFor(port: number, database: string) {
  return `postgres://postgres:postgres@127.0.0.1:${port}/${database}?sslmode=disable`;
}

export function dbFromClient(client: Client): Db {
  return {
    exec: async (sql) => {
      await client.query(sql);
    },
    query: async (sql, params) => (await client.query(sql, params as unknown[] | undefined)).rows,
  };
}

// Creates an empty database on the test server and returns a connected client.
export async function createDatabase(server: TestPostgres, name: string): Promise<Client> {
  await server.admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await server.admin.query(`CREATE DATABASE "${name}"`);
  const client = new Client({ connectionString: server.url(name) });
  await client.connect();
  return client;
}

// Same, for a process that runs several queries at once.
export function dbFromPool(pool: Pool): Db {
  return {
    exec: async (sql) => {
      await pool.query(sql);
    },
    query: async (sql, params) => (await pool.query(sql, params as unknown[] | undefined)).rows,
  };
}
