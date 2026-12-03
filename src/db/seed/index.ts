import { drizzle } from "drizzle-orm/postgres-js";
import { notInArray, sql } from "drizzle-orm";
import postgres from "postgres";
import { permissions, rolePermissions, roles, taxRates } from "../schema";
import { PERMISSIONS, ROLES } from "./access-data";
import { DEFAULT_TAX_RATES } from "./catalog-data";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client);

  try {
    await db.transaction(async (tx) => {
      const knownRows = await tx
        .select({ code: permissions.code })
        .from(permissions);
      const knownCodes = new Set(knownRows.map((row) => row.code));
      const newCodes = new Set(
        PERMISSIONS.map((permission) => permission.code).filter(
          (code) => !knownCodes.has(code),
        ),
      );

      await tx
        .insert(permissions)
        .values(PERMISSIONS.map((permission) => ({ ...permission })))
        .onConflictDoUpdate({
          target: permissions.code,
          set: {
            module: sql`excluded.module`,
            nameTh: sql`excluded.name_th`,
            nameJa: sql`excluded.name_ja`,
          },
        });

      // Permissions that are no longer defined are removed; their role grants
      // are removed with them (cascade).
      await tx.delete(permissions).where(
        notInArray(
          permissions.code,
          PERMISSIONS.map((permission) => permission.code),
        ),
      );

      const permissionRows = await tx
        .select({ id: permissions.id, code: permissions.code })
        .from(permissions);
      const permissionIdByCode = new Map(
        permissionRows.map((row) => [row.code, row.id]),
      );

      for (const role of ROLES) {
        const [roleRow] = await tx
          .insert(roles)
          .values({
            code: role.code,
            nameTh: role.nameTh,
            nameJa: role.nameJa,
            description: role.description,
            isSystem: true,
          })
          .onConflictDoUpdate({
            target: roles.code,
            set: {
              nameTh: role.nameTh,
              nameJa: role.nameJa,
              description: role.description,
              isSystem: true,
            },
          })
          .returning({ id: roles.id });

        // Default grants are applied only for permissions that are new to this
        // database, so changes an Owner makes later are not reset by re-seeding.
        const grants = role.permissions
          .filter((code) => newCodes.has(code))
          .map((code) => {
            const permissionId = permissionIdByCode.get(code);
            if (!permissionId) throw new Error(`Unknown permission: ${code}`);
            return { roleId: roleRow.id, permissionId };
          });
        if (grants.length > 0) {
          await tx.insert(rolePermissions).values(grants).onConflictDoNothing();
        }
      }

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
