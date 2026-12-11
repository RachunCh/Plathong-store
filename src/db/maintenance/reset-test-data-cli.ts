// Usage (see the README, "Cleaning test data before real use"):
//   npm run db:reset-test-data -- --products=zero [--delete-other-users=<owner email>]   (dry run)
//   npm run db:reset-test-data -- --products=zero --confirm=<database host shown by the dry run>
import postgres from "postgres";
import { type ProductsMode, type Row, describeData, findKeeper, listUsers, resetTestData } from "./reset-test-data";

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((item) => item.startsWith(prefix))?.slice(prefix.length);
}

function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) fail("DATABASE_URL is not set");

  const products = arg("products") as ProductsMode | undefined;
  if (products !== "keep" && products !== "zero" && products !== "delete") {
    fail(
      "Choose what happens to the products with --products=...\n" +
        "  keep   keep products and their stock (history restarts with an 'Opening stock' entry)\n" +
        "  zero   keep products, set every stock to 0 (then load the real counts with the stock import)\n" +
        "  delete delete the products too (their photos stay in storage)",
    );
  }
  const customers = process.argv.includes("--keep-customers") ? "keep" : "delete";
  const keepUser = arg("delete-other-users");
  if (process.argv.includes("--delete-other-users") || keepUser === "") {
    fail("--delete-other-users needs the email of the Owner to keep, e.g. --delete-other-users=owner@example.com");
  }

  // Only the host and database name are ever printed, never the password.
  const parsed = new URL(url!);
  const host = parsed.hostname;
  const database = parsed.pathname.replace(/^\//, "");

  const client = postgres(url!, { max: 1, prepare: false });
  const run = { query: async (sql: string) => (await client.unsafe(sql)) as unknown as Row[] };
  try {
    const counts = await describeData(run);
    const line = (title: string, data: Record<string, number>) =>
      console.log(`${title}\n${Object.entries(data).map(([name, n]) => `    ${name.padEnd(22)} ${n}`).join("\n")}`);

    console.log(`\nDatabase: ${database} on ${host}\n`);
    line("Will be DELETED:", counts.cleared);
    if (products === "delete") line("Will be DELETED (products):", counts.products);
    else if (products === "zero") console.log(`Products: kept (${counts.products.products}), every stock set to 0\n`);
    else console.log(`Products: kept (${counts.products.products}) with their stock\n`);
    if (customers === "delete") line("Will be DELETED (customers):", counts.customers);
    else console.log(`Customers: kept (${counts.customers.customers})\n`);
    if (keepUser) {
      const keeper = await findKeeper(run, keepUser);
      const others = (await listUsers(run)).filter((user) => user.id !== keeper.id);
      console.log(`Users and their logins that will be DELETED FOR GOOD (${others.length}):`);
      for (const user of others) console.log(`    ${user.email.padEnd(34)} ${user.name} (${user.role}${user.active ? "" : ", deactivated"})`);
      console.log(`\nThe one user kept: ${keeper.email} (${keeper.name}, owner)\n`);
      line("Kept as they are:", Object.fromEntries(Object.entries(counts.kept).filter(([name]) => name !== "user_profiles")));
    } else {
      line("Kept as they are:", counts.kept);
    }

    if (arg("confirm") !== host) {
      console.log(
        `\nThis was a DRY RUN: nothing was changed.\n` +
          `If this is the right database and you are sure, run the same command again with:\n` +
          `    --confirm=${host}\n`,
      );
      return;
    }

    const result = await resetTestData(run, { products, customers, deleteUsersExcept: keepUser });
    console.log("\nDone. The clean-up was checked and saved in one go.");
    line("Now:", result.after.cleared);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
