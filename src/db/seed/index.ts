import { drizzle } from "drizzle-orm/postgres-js";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { permissions, rolePermissions, roles } from "../schema";
import { PERMISSIONS, ROLES } from "./access-data";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client);

  try {
    await db.transaction(async (tx) => {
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

        // Default grants are applied only the first time, so permission changes
        // an Owner makes through the app are not reset by re-seeding.
        const existing = await tx
          .select({ permissionId: rolePermissions.permissionId })
          .from(rolePermissions)
          .where(eq(rolePermissions.roleId, roleRow.id))
          .limit(1);
        if (existing.length > 0) continue;

        const grants = role.permissions.map((code) => {
          const permissionId = permissionIdByCode.get(code);
          if (!permissionId) throw new Error(`Unknown permission: ${code}`);
          return { roleId: roleRow.id, permissionId };
        });
        await tx.insert(rolePermissions).values(grants);
      }
    });

    console.log(
      `Seeded ${PERMISSIONS.length} permissions and ${ROLES.length} roles.`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
