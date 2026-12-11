import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { resetDatabase, rows } from "../support/db-helpers";
import { addUser, roleId } from "../support/fixtures";

// The Supabase Auth admin API is replaced by an in-memory stand-in that writes the
// same rows (auth.users) the real service would, and records what was asked.
const auth = vi.hoisted(() => ({
  banned: [] as { id: string; banned: boolean }[],
  tokenFails: false,
  failBan: false,
}));

vi.mock("@/server/auth/admin", () => ({
  createAuthUser: vi.fn(async (email: string) => {
    const { rows, run } = await import("../support/db-helpers");
    const taken = await rows("select 1 from auth.users where email = $1", [email]);
    if (taken.length) return { ok: false, error: "duplicate_email" };
    const id = (await import("node:crypto")).randomUUID();
    await run("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    return { ok: true, id };
  }),
  deleteAuthUser: vi.fn(async (id: string) => {
    const { run } = await import("../support/db-helpers");
    await run("delete from auth.users where id = $1", [id]);
  }),
  createPasswordToken: vi.fn(async () =>
    auth.tokenFails ? { ok: false, error: "account_failed" } : { ok: true, token: "tok-123" },
  ),
  setAuthBanned: vi.fn(async (id: string, banned: boolean) => {
    if (auth.failBan) return { ok: false, error: "account_failed" };
    auth.banned.push({ id, banned });
    return { ok: true };
  }),
}));

import {
  canAssignRole,
  canManageUser,
  createUser,
  getUser,
  listAssignableRoles,
  canSeeUser,
  listUsers,
  updateUser,
} from "@/server/users/service";

beforeEach(async () => {
  await resetDatabase();
  auth.banned.length = 0;
  auth.tokenFails = false;
  auth.failBan = false;
});

const actorOf = (user: { id: string }, roleCode: string) => ({ id: user.id, roleCode });

describe("who can manage whom", () => {
  const A = randomUUID();
  const B = randomUUID();

  it("an Owner manages everyone and assigns every role", () => {
    for (const target of ["owner", "admin", "staff"]) {
      expect(canManageUser({ id: A, roleCode: "owner" }, B, target)).toBe(true);
      expect(canAssignRole({ id: A, roleCode: "owner" }, target)).toBe(true);
    }
  });

  it("an Admin manages Staff only (plus their own account) and only hands out the Staff role", () => {
    const admin = { id: A, roleCode: "admin" };
    expect(canManageUser(admin, B, "staff")).toBe(true);
    expect(canManageUser(admin, B, "admin")).toBe(false);
    expect(canManageUser(admin, B, "owner")).toBe(false);
    expect(canManageUser(admin, A, "admin")).toBe(true);
    expect(canAssignRole(admin, "staff")).toBe(true);
    expect(canAssignRole(admin, "admin")).toBe(false);
    expect(canAssignRole(admin, "owner")).toBe(false);
  });

  it("Staff can only edit their own account", () => {
    const staff = { id: A, roleCode: "staff" };
    expect(canManageUser(staff, A, "staff")).toBe(true);
    expect(canManageUser(staff, B, "owner")).toBe(false);
    expect(canAssignRole(staff, "owner")).toBe(false);
  });
});

describe("listAssignableRoles", () => {
  it("offers an Owner all three roles in order, and an Admin only Staff", async () => {
    const owner = await listAssignableRoles({ id: randomUUID(), roleCode: "owner" });
    expect(owner.map((r) => r.code)).toEqual(["owner", "admin", "staff"]);
    const admin = await listAssignableRoles({ id: randomUUID(), roleCode: "admin" });
    expect(admin.map((r) => r.code)).toEqual(["staff"]);
  });
});

describe("createUser", () => {
  const input = async (patch: Record<string, unknown> = {}) => ({
    email: "new@test.local",
    displayName: "New Person",
    roleId: await roleId("staff"),
    preferredLanguage: "th" as const,
    ...patch,
  });

  it("creates the account and profile, then hands the one-time token to the delivery function", async () => {
    const owner = await addUser({ role: "owner" });
    const delivered: string[] = [];
    const result = await createUser(actorOf(owner, "owner"), await input(), async (token) => {
      delivered.push(token);
    });
    expect(result.ok).toBe(true);
    expect(delivered).toEqual(["tok-123"]);
    const profile = (
      await rows("select display_name, preferred_language, is_active, created_by from user_profiles where display_name = 'New Person'")
    )[0];
    expect(profile).toMatchObject({ preferred_language: "th", is_active: true, created_by: owner.id });
  });

  it("never involves a password anywhere", async () => {
    const owner = await addUser({ role: "owner" });
    const result = await createUser(actorOf(owner, "owner"), await input(), async () => {});
    if (!result.ok) throw new Error("setup failed");
    expect(JSON.stringify(result.after)).not.toMatch(/password/i);
  });

  it("an Admin can create Staff but not another Admin or an Owner", async () => {
    const admin = await addUser({ role: "admin" });
    expect((await createUser(actorOf(admin, "admin"), await input(), async () => {})).ok).toBe(true);
    for (const role of ["admin", "owner"] as const) {
      const result = await createUser(
        actorOf(admin, "admin"),
        await input({ email: `${role}@test.local`, roleId: await roleId(role) }),
        async () => {},
      );
      expect(result).toEqual({ ok: false, error: "cannot_manage_user" });
    }
  });

  it("refuses a duplicate email and an unknown role", async () => {
    const owner = await addUser({ role: "owner" });
    await createUser(actorOf(owner, "owner"), await input(), async () => {});
    expect(await createUser(actorOf(owner, "owner"), await input(), async () => {})).toEqual({ ok: false, error: "duplicate_email" });
    expect(
      await createUser(actorOf(owner, "owner"), await input({ email: "x@test.local", roleId: randomUUID() }), async () => {}),
    ).toEqual({ ok: false, error: "invalid_role" });
  });

  it("keeps nothing if the email can't be sent", async () => {
    const owner = await addUser({ role: "owner" });
    const before = (await rows("select 1 from auth.users")).length;
    const result = await createUser(actorOf(owner, "owner"), await input(), async () => {
      throw new Error("smtp down");
    });
    expect(result).toEqual({ ok: false, error: "email_failed" });
    expect(await rows("select 1 from auth.users")).toHaveLength(before);
    expect(await rows("select 1 from user_profiles where display_name = 'New Person'")).toHaveLength(0);
  });

  it("keeps nothing if the one-time link can't be created", async () => {
    const owner = await addUser({ role: "owner" });
    auth.tokenFails = true;
    let delivered = false;
    const result = await createUser(actorOf(owner, "owner"), await input(), async () => {
      delivered = true;
    });
    expect(result).toEqual({ ok: false, error: "email_failed" });
    expect(delivered).toBe(false);
    expect(await rows("select 1 from user_profiles where display_name = 'New Person'")).toHaveLength(0);
  });
});

describe("updateUser", () => {
  const base = { displayName: "Edited", preferredLanguage: "ja" as const };

  it("an Owner can change another user's name, language, role and status", async () => {
    const owner = await addUser({ role: "owner" });
    const staff = await addUser({ role: "staff", name: "Old" });
    const result = await updateUser(actorOf(owner, "owner"), staff.id, {
      ...base,
      roleId: await roleId("admin"),
      isActive: false,
    });
    expect(result).toMatchObject({
      ok: true,
      before: { displayName: "Old", roleCode: "staff", isActive: true },
      after: { displayName: "Edited", roleCode: "admin", isActive: false, preferredLanguage: "ja" },
    });
    const profile = (await rows("select deactivated_at from user_profiles where id = $1", [staff.id]))[0];
    expect(profile.deactivated_at).not.toBeNull();
  });

  it("deactivating bans the login, and reactivating lifts the ban", async () => {
    const owner = await addUser({ role: "owner" });
    const staff = await addUser({ role: "staff" });
    await updateUser(actorOf(owner, "owner"), staff.id, { ...base, roleId: await roleId("staff"), isActive: false });
    await updateUser(actorOf(owner, "owner"), staff.id, { ...base, roleId: await roleId("staff"), isActive: true });
    expect(auth.banned).toEqual([
      { id: staff.id, banned: true },
      { id: staff.id, banned: false },
    ]);
    expect((await rows("select deactivated_at from user_profiles where id = $1", [staff.id]))[0].deactivated_at).toBeNull();
  });

  it("saves nothing if the account service fails while changing the status", async () => {
    const owner = await addUser({ role: "owner" });
    const staff = await addUser({ role: "staff" });
    auth.failBan = true;
    const result = await updateUser(actorOf(owner, "owner"), staff.id, {
      ...base,
      roleId: await roleId("staff"),
      isActive: false,
    });
    expect(result).toEqual({ ok: false, error: "account_failed" });
    const profile = (await rows("select is_active, display_name from user_profiles where id = $1", [staff.id]))[0];
    expect(profile).toMatchObject({ is_active: true, display_name: "Test User" });
  });

  it("you can't change your own role or deactivate yourself, but can rename yourself", async () => {
    const owner = await addUser({ role: "owner" });
    const actor = actorOf(owner, "owner");
    expect(await updateUser(actor, owner.id, { ...base, roleId: await roleId("staff"), isActive: true })).toEqual({
      ok: false,
      error: "cannot_change_self",
    });
    expect(await updateUser(actor, owner.id, { ...base, roleId: await roleId("owner"), isActive: false })).toEqual({
      ok: false,
      error: "cannot_change_self",
    });
    expect(await updateUser(actor, owner.id, base)).toMatchObject({
      ok: true,
      after: { displayName: "Edited", roleCode: "owner", isActive: true },
    });
  });

  it("an Admin can't touch an Owner or another Admin, or promote anyone", async () => {
    const admin = await addUser({ role: "admin" });
    const owner = await addUser({ role: "owner" });
    const otherAdmin = await addUser({ role: "admin" });
    const staff = await addUser({ role: "staff" });
    const actor = actorOf(admin, "admin");
    expect(await updateUser(actor, owner.id, { ...base, roleId: await roleId("owner"), isActive: true })).toEqual({
      ok: false,
      error: "cannot_manage_user",
    });
    expect(await updateUser(actor, otherAdmin.id, { ...base, roleId: await roleId("admin"), isActive: false })).toEqual({
      ok: false,
      error: "cannot_manage_user",
    });
    expect(await updateUser(actor, staff.id, { ...base, roleId: await roleId("admin"), isActive: true })).toEqual({
      ok: false,
      error: "cannot_manage_user",
    });
    expect(await updateUser(actor, staff.id, { ...base, roleId: await roleId("staff"), isActive: true })).toMatchObject({ ok: true });
  });

  it("always keeps one active Owner", async () => {
    const a = await addUser({ role: "owner" });
    const b = await addUser({ role: "owner" });
    // b (an Owner) demotes a: allowed because b stays an active Owner.
    expect(await updateUser(actorOf(b, "owner"), a.id, { ...base, roleId: await roleId("staff"), isActive: true })).toMatchObject({ ok: true });
    // Now b is the only Owner: they can't demote themselves and an Admin can't touch them.
    expect(await updateUser(actorOf(b, "owner"), b.id, { ...base, roleId: await roleId("staff"), isActive: true })).toEqual({
      ok: false,
      error: "cannot_change_self",
    });
    const admin = await addUser({ role: "admin" });
    expect(await updateUser(actorOf(admin, "admin"), b.id, { ...base, roleId: await roleId("staff"), isActive: true })).toEqual({
      ok: false,
      error: "cannot_manage_user",
    });
  });

  it("reports an unknown user or role", async () => {
    const owner = await addUser({ role: "owner" });
    const actor = actorOf(owner, "owner");
    expect(await updateUser(actor, randomUUID(), base)).toEqual({ ok: false, error: "not_found" });
    const staff = await addUser();
    expect(await updateUser(actor, staff.id, { ...base, roleId: randomUUID(), isActive: true })).toEqual({
      ok: false,
      error: "invalid_role",
    });
  });
});

describe("listUsers / getUser", () => {
  it("lists active users first, then by name, with the email and role", async () => {
    await addUser({ name: "Zed", email: "zed@test.local", role: "owner" });
    await addUser({ name: "Amy", email: "amy@test.local", active: false });
    await addUser({ name: "Bob", email: "bob@test.local" });
    const list = await listUsers();
    expect(list.map((u) => [u.displayName, u.isActive])).toEqual([
      ["Bob", true],
      ["Zed", true],
      ["Amy", false],
    ]);
    expect(list[0]).toMatchObject({ email: "bob@test.local", roleCode: "staff" });
    expect(Object.keys(list[0]).sort()).toEqual([
      "displayName", "email", "id", "isActive", "preferredLanguage", "roleCode", "roleId", "roleNameJa", "roleNameTh",
    ]);
  });

  it("hides Owner accounts from anyone who is not an Owner, and shows everyone to an Owner", async () => {
    const owner = await addUser({ name: "Boss", email: "boss@test.local", role: "owner" });
    const admin = await addUser({ name: "Admin A", email: "a@test.local", role: "admin" });
    await addUser({ name: "Admin B", email: "b@test.local", role: "admin" });
    await addUser({ name: "Staff S", email: "s@test.local", role: "staff" });
    await addUser({ name: "Gone", email: "gone@test.local", role: "owner", active: false });

    const seenByAdmin = await listUsers({ id: admin.id, roleCode: "admin" });
    expect(seenByAdmin.map((u) => u.displayName).sort()).toEqual(["Admin A", "Admin B", "Staff S"]);
    expect(JSON.stringify(seenByAdmin)).not.toContain("boss@test.local"); // not even the email
    expect((await listUsers({ id: randomUUID(), roleCode: "staff" })).some((u) => u.roleCode === "owner")).toBe(false);

    const seenByOwner = await listUsers({ id: owner.id, roleCode: "owner" });
    expect(seenByOwner).toHaveLength(5);
    expect((await listUsers()).length).toBe(5); // the plain call is unchanged
  });

  it("canSeeUser: only an Owner sees an Owner; everyone sees Admins and Staff", () => {
    expect(canSeeUser({ id: "x", roleCode: "owner" }, "owner")).toBe(true);
    expect(canSeeUser({ id: "x", roleCode: "admin" }, "owner")).toBe(false);
    expect(canSeeUser({ id: "x", roleCode: "staff" }, "owner")).toBe(false);
    for (const role of ["admin", "staff"]) {
      expect(canSeeUser({ id: "x", roleCode: "admin" }, role)).toBe(true);
    }
  });

  it("getUser returns null for an unknown id", async () => {
    expect(await getUser(randomUUID())).toBeNull();
    const user = await addUser({ name: "Cat", lang: "ja" });
    expect(await getUser(user.id)).toMatchObject({ displayName: "Cat", preferredLanguage: "ja" });
  });
});
