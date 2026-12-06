import { resetAndSeed, type Db } from "./seed-base";

// Talks to the same in-memory database as the app code under test, through the
// app's own postgres.js client (set up by src/db/index.ts).
function appDb(): Db {
  const client = (globalThis as unknown as {
    pgClient: {
      unsafe: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
    };
  }).pgClient;
  return {
    exec: async (sql) => {
      await client.unsafe(sql);
    },
    query: (sql, params) => client.unsafe(sql, params),
  };
}

// Loads the app's db first (creating the client), then returns raw helpers.
export async function testDb() {
  await import("@/db");
  return appDb();
}

export async function resetDatabase() {
  await resetAndSeed(await testDb());
}

export async function rows<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
  return (await (await testDb()).query(sql, params)) as T[];
}

export async function run(sql: string, params?: unknown[]) {
  await (await testDb()).query(sql, params);
}
