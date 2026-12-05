import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUid, authUsers } from "drizzle-orm/supabase";
import { timestamps } from "./columns";

// The app writes through the server's direct DB connection, which is not
// subject to these policies. They only limit what Supabase client roles can read.
export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    description: text("description"),
    // Built-in roles cannot be deleted.
    isSystem: boolean("is_system").notNull().default(false),
    ...timestamps,
  },
  () => [
    pgPolicy("roles_read_authenticated", {
      for: "select",
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
).enableRLS();

export const permissions = pgTable(
  "permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    module: text("module").notNull(),
    nameTh: text("name_th").notNull(),
    nameJa: text("name_ja").notNull(),
    description: text("description"),
    ...timestamps,
  },
  () => [
    pgPolicy("permissions_read_authenticated", {
      for: "select",
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
).enableRLS();

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.permissionId] }),
    index("role_permissions_permission_id_idx").on(table.permissionId),
    pgPolicy("role_permissions_read_authenticated", {
      for: "select",
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
).enableRLS();

export const userProfiles = pgTable(
  "user_profiles",
  {
    // Same id as the Supabase Auth user; credentials stay in auth.users.
    id: uuid("id")
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "restrict" }),
    displayName: text("display_name").notNull(),
    preferredLanguage: text("preferred_language").notNull().default("th"),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    isActive: boolean("is_active").notNull().default(true),
    // Set for accounts created with a system-generated initial password; the user
    // must choose their own password before using the app.
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    createdBy: uuid("created_by").references(
      (): AnyPgColumn => userProfiles.id,
      { onDelete: "set null" },
    ),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("user_profiles_role_id_idx").on(table.roleId),
    check(
      "user_profiles_preferred_language_check",
      sql`${table.preferredLanguage} in ('th', 'ja')`,
    ),
    check(
      "user_profiles_deactivated_consistency_check",
      sql`(${table.isActive} and ${table.deactivatedAt} is null) or (not ${table.isActive} and ${table.deactivatedAt} is not null)`,
    ),
    pgPolicy("user_profiles_read_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.id} = ${authUid}`,
    }),
  ],
).enableRLS();

export type Role = typeof roles.$inferSelect;
export type Permission = typeof permissions.$inferSelect;
export type UserProfile = typeof userProfiles.$inferSelect;
