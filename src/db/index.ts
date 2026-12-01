import "server-only";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  pgClient?: ReturnType<typeof postgres>;
};

function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  // `prepare: false` is required for Supabase's transaction pooler.
  return postgres(url, { prepare: false });
}

// Reuse the client across hot reloads in development.
const client = (globalForDb.pgClient ??= createClient());

export const db = drizzle(client, { schema });
