import { applyMigrations, resetAndSeed } from "../support/seed-base";
import { createDatabase, dbFromClient, startPostgres } from "../support/postgres";

// Starts one real PostgreSQL (with the real migrations applied) for the whole run
// and stops it at the end. The app code under test connects to it through
// DATABASE_URL (see vitest.config.mts).
const PORT = 54331;

export default async function setup() {
  const server = await startPostgres(PORT);
  const client = await createDatabase(server, "plathong_test");
  const db = dbFromClient(client);
  await applyMigrations(db);
  await resetAndSeed(db);
  await client.end();

  return async () => {
    await server.stop();
  };
}
