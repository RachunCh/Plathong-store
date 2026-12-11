import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { accessNeedsSync, syncAccessData } from "@/db/seed/sync-access";

// Run once when the server starts (see src/instrumentation.ts): brings the permissions in the
// database up to date with the code, so a new feature's permission, and its default grants to
// Admin and Staff, exist without anyone running a command. It looks first (two small queries)
// and only writes when something is missing. A problem here is logged, never fatal: the app
// still starts, and the Owner always has every permission anyway (see `loadUserAccess`).
// No `server-only` import and its own short-lived connection: it runs outside the normal app.
export async function syncAccessAtStartup(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const client = postgres(url, { max: 1, prepare: false, connect_timeout: 5 });
  try {
    const db = drizzle(client);
    if (!(await accessNeedsSync(db))) return;
    const { added } = await db.transaction((tx) => syncAccessData(tx));
    console.log(added.length > 0 ? `Permissions synced; new: ${added.join(", ")}` : "Permissions synced");
  } catch (error) {
    console.error("Could not sync the permissions at start-up", error);
  } finally {
    await client.end({ timeout: 2 }).catch(() => undefined);
  }
}
