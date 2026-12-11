import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { taxRates } from "../schema";
import { PERMISSIONS, ROLES } from "./access-data";
import { DEFAULT_TAX_RATES } from "./catalog-data";
import { syncAccessData } from "./sync-access";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client);

  try {
    await db.transaction(async (tx) => {
      // Permissions, roles and the default grants (shared with the app's start-up sync).
      await syncAccessData(tx);

      await tx
        .insert(taxRates)
        .values(DEFAULT_TAX_RATES.map((rate) => ({ ...rate })))
        .onConflictDoNothing({ target: taxRates.ratePercentage });
    });

    console.log(
      `Seeded ${PERMISSIONS.length} permissions, ${ROLES.length} roles and ${DEFAULT_TAX_RATES.length} tax rates.`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
