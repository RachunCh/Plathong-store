import "server-only";

import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { roles, userProfiles } from "@/db/schema";
import {
  createAuthUser,
  createPasswordToken,
  deleteAuthUser,
  setAuthBanned,
} from "@/server/auth/admin";
import type { CreateUserInput, UpdateUserInput } from "./schema";

export type Actor = { id: string; roleCode: string };

// Only what the screens show.
export type UserDetail = {
  id: string;
  email: string | null;
  displayName: string;
  roleId: string;
  roleCode: string;
  roleNameTh: string;
  roleNameJa: string;
  preferredLanguage: "th" | "ja";
  isActive: boolean;
};

export type RoleOption = {
  id: string;
  code: string;
  nameTh: string;
  nameJa: string;
};

// Owner accounts are visible to Owners only: an Admin never sees them in the list or opens them.
export function canSeeUser(actor: Actor, targetRole: string) {
  return actor.roleCode === "owner" || targetRole !== "owner";
}

// Owners manage everyone. Admins manage Staff accounts only, so an Admin can't
// promote themselves or touch an Owner. Anyone may edit their own name/language.
export function canManageUser(actor: Actor, targetId: string, targetRole: string) {
  return actor.roleCode === "owner" || targetRole === "staff" || actor.id === targetId;
}

export function canAssignRole(actor: Actor, roleCode: string) {
  return actor.roleCode === "owner" || roleCode === "staff";
}

export type UserError =
  | "not_found"
  | "invalid_role"
  | "cannot_manage_user"
  | "cannot_change_self"
  | "last_owner"
  | "duplicate_email"
  | "email_failed"
  | "account_failed";

const detailSelect = {
  id: userProfiles.id,
  email: sql<string | null>`(select u.email from auth.users u where u.id = ${userProfiles.id})`,
  displayName: userProfiles.displayName,
  roleId: roles.id,
  roleCode: roles.code,
  roleNameTh: roles.nameTh,
  roleNameJa: roles.nameJa,
  preferredLanguage: sql<"th" | "ja">`${userProfiles.preferredLanguage}`,
  isActive: userProfiles.isActive,
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// `actor`: who is looking. Without them being an Owner, Owner accounts are left out.
export async function listUsers(actor?: Actor): Promise<UserDetail[]> {
  const hideOwners = actor !== undefined && actor.roleCode !== "owner";
  return db
    .select(detailSelect)
    .from(userProfiles)
    .innerJoin(roles, eq(roles.id, userProfiles.roleId))
    .where(hideOwners ? ne(roles.code, "owner") : undefined)
    .orderBy(
      sql`${userProfiles.isActive} desc`,
      asc(sql`lower(${userProfiles.displayName})`),
    );
}

export async function getUser(id: string): Promise<UserDetail | null> {
  const [row] = await db
    .select(detailSelect)
    .from(userProfiles)
    .innerJoin(roles, eq(roles.id, userProfiles.roleId))
    .where(eq(userProfiles.id, id));
  return row ?? null;
}

// Roles the actor is allowed to hand out.
export async function listAssignableRoles(actor: Actor): Promise<RoleOption[]> {
  const rows = await db
    .select({ id: roles.id, code: roles.code, nameTh: roles.nameTh, nameJa: roles.nameJa })
    .from(roles)
    .orderBy(asc(roles.code));
  const order = ["owner", "admin", "staff"];
  return rows
    .filter((role) => canAssignRole(actor, role.code))
    .sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
}

// What goes into the audit log: no ids or other internals.
export const userAuditView = (user: UserDetail) => ({
  email: user.email,
  displayName: user.displayName,
  role: user.roleCode,
  preferredLanguage: user.preferredLanguage,
  isActive: user.isActive,
});

export type CreateUserResult =
  | { ok: true; after: UserDetail }
  | { ok: false; error: UserError };

// The account is created with no password. `deliver` emails the new user a one-time
// link to set their own, so nobody (including the admin) ever knows a password. If
// the link can't be created or sent, nothing is kept.
export async function createUser(
  actor: Actor,
  input: CreateUserInput,
  deliver: (token: string) => Promise<void>,
): Promise<CreateUserResult> {
  const [role] = await db.select().from(roles).where(eq(roles.id, input.roleId));
  if (!role) return { ok: false, error: "invalid_role" };
  if (!canAssignRole(actor, role.code)) {
    return { ok: false, error: "cannot_manage_user" };
  }

  const created = await createAuthUser(input.email);
  if (!created.ok) return created;

  const rollback = async () => {
    await db.delete(userProfiles).where(eq(userProfiles.id, created.id));
    await deleteAuthUser(created.id);
  };

  try {
    await db.insert(userProfiles).values({
      id: created.id,
      displayName: input.displayName,
      roleId: role.id,
      preferredLanguage: input.preferredLanguage,
      createdBy: actor.id,
    });
  } catch (error) {
    // Don't leave a login that has no profile.
    await deleteAuthUser(created.id);
    throw error;
  }

  const token = await createPasswordToken(input.email);
  if (!token.ok) {
    await rollback();
    return { ok: false, error: "email_failed" };
  }
  try {
    await deliver(token.token);
  } catch (error) {
    console.error("Sending the set-password email failed", error);
    await rollback();
    return { ok: false, error: "email_failed" };
  }
  return { ok: true, after: (await getUser(created.id))! };
}

export type UpdateUserResult =
  | { ok: true; before: UserDetail; after: UserDetail }
  | { ok: false; error: UserError };

async function activeOwnersExcept(tx: Tx, userId: string): Promise<number> {
  const owners = await tx
    .select({ id: userProfiles.id })
    .from(userProfiles)
    .innerJoin(roles, eq(roles.id, userProfiles.roleId))
    .where(
      and(
        eq(roles.code, "owner"),
        eq(userProfiles.isActive, true),
        ne(userProfiles.id, userId),
      ),
    )
    .for("update");
  return owners.length;
}

// `roleId` and `isActive` are left unchanged when not given (editing yourself).
export async function updateUser(
  actor: Actor,
  id: string,
  input: Partial<Pick<UpdateUserInput, "roleId" | "isActive">> &
    Pick<UpdateUserInput, "displayName" | "preferredLanguage">,
): Promise<UpdateUserResult> {
  return db.transaction(async (tx): Promise<UpdateUserResult> => {
    const [locked] = await tx
      .select({ id: userProfiles.id })
      .from(userProfiles)
      .where(eq(userProfiles.id, id))
      .for("update");
    if (!locked) return { ok: false, error: "not_found" };

    const [before] = await tx
      .select(detailSelect)
      .from(userProfiles)
      .innerJoin(roles, eq(roles.id, userProfiles.roleId))
      .where(eq(userProfiles.id, id));

    if (!canManageUser(actor, id, before.roleCode)) {
      return { ok: false, error: "cannot_manage_user" };
    }

    let newRole = { id: before.roleId, code: before.roleCode };
    if (input.roleId !== undefined && input.roleId !== before.roleId) {
      const [role] = await tx
        .select({ id: roles.id, code: roles.code })
        .from(roles)
        .where(eq(roles.id, input.roleId));
      if (!role) return { ok: false, error: "invalid_role" };
      if (!canAssignRole(actor, role.code)) {
        return { ok: false, error: "cannot_manage_user" };
      }
      newRole = role;
    }
    const isActive = input.isActive ?? before.isActive;

    const roleChanged = newRole.id !== before.roleId;
    const statusChanged = isActive !== before.isActive;
    if ((roleChanged || statusChanged) && actor.id === id) {
      return { ok: false, error: "cannot_change_self" };
    }
    if (
      before.roleCode === "owner" &&
      before.isActive &&
      (newRole.code !== "owner" || !isActive) &&
      (await activeOwnersExcept(tx, id)) === 0
    ) {
      return { ok: false, error: "last_owner" };
    }

    await tx
      .update(userProfiles)
      .set({
        displayName: input.displayName,
        preferredLanguage: input.preferredLanguage,
        roleId: newRole.id,
        isActive,
        deactivatedAt: isActive ? null : (before.isActive ? new Date() : undefined),
      })
      .where(eq(userProfiles.id, id));

    // Inside the transaction: if the account service fails, nothing is saved.
    if (statusChanged) {
      const result = await setAuthBanned(id, !isActive);
      if (!result.ok) throw new AccountError();
    }

    const [after] = await tx
      .select(detailSelect)
      .from(userProfiles)
      .innerJoin(roles, eq(roles.id, userProfiles.roleId))
      .where(eq(userProfiles.id, id));
    return { ok: true, before, after };
  }).catch((error) => {
    if (error instanceof AccountError) return { ok: false, error: "account_failed" };
    throw error;
  });
}

class AccountError extends Error {}
