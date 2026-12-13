import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { resetDatabase, run } from "../support/db-helpers";
import { addUser } from "../support/fixtures";
import { findActiveUserByEmail, loadUserAccess } from "@/server/auth/access";
import { resetRequestAllowed } from "@/server/auth/reset-throttle";

beforeEach(resetDatabase);

describe("loadUserAccess", () => {
  it("returns the profile with the role's permissions", async () => {
    const owner = await addUser({ role: "owner", name: "Boss", lang: "ja" });
    const user = await loadUserAccess(owner.id);
    expect(user).toMatchObject({ id: owner.id, displayName: "Boss", preferredLanguage: "ja", role: { code: "owner" } });
    expect(user?.permissions.has("user.manage")).toBe(true);
    expect(user?.permissions.has("role.manage")).toBe(true);
  });

  it("gives Staff only the Staff permissions", async () => {
    const staff = await addUser({ role: "staff" });
    const user = await loadUserAccess(staff.id);
    expect([...(user?.permissions ?? [])].sort()).toEqual(["customer.manage", "customer.view", "product.view", "sale.cancel", "sale.create", "sale.free", "sale.view"]);
  });

  it("returns nothing for a deactivated user or an id without a profile", async () => {
    const gone = await addUser({ active: false });
    expect(await loadUserAccess(gone.id)).toBeNull();
    expect(await loadUserAccess(randomUUID())).toBeNull();
  });

  it("follows permission changes made in the database", async () => {
    const staff = await addUser({ role: "staff" });
    await run("delete from role_permissions where role_id = (select id from roles where code = 'staff') and permission_id = (select id from permissions where code = 'product.view')");
    expect((await loadUserAccess(staff.id))?.permissions.has("product.view")).toBe(false);
  });
});

describe("findActiveUserByEmail", () => {
  it("finds an active account by email ignoring case", async () => {
    const user = await addUser({ email: "somchai@test.local", name: "Somchai", lang: "ja" });
    expect(await findActiveUserByEmail("somchai@test.local")).toEqual({ id: user.id, displayName: "Somchai", preferredLanguage: "ja" });
  });

  it("finds nothing for unknown or deactivated accounts", async () => {
    await addUser({ email: "gone@test.local", active: false });
    expect(await findActiveUserByEmail("gone@test.local")).toBeNull();
    expect(await findActiveUserByEmail("nobody@test.local")).toBeNull();
  });
});

describe("resetRequestAllowed (password email limit)", () => {
  const request = (userId: string, minutesAgo: number) =>
    run(
      "insert into audit_logs (actor_id, action, entity_type, entity_id, created_at) values ($1::uuid, 'auth.password_reset_requested', 'user', $1::text, now() - make_interval(mins => $2::int))",
      [userId, minutesAgo],
    );

  it("allows the first request", async () => {
    const user = await addUser();
    expect(await resetRequestAllowed(user.id)).toBe(true);
  });

  it("blocks a second request within a minute but allows it after", async () => {
    const user = await addUser();
    await request(user.id, 0);
    expect(await resetRequestAllowed(user.id)).toBe(false);
    const other = await addUser();
    await request(other.id, 2);
    expect(await resetRequestAllowed(other.id)).toBe(true);
  });

  it("allows at most 5 requests an hour per account", async () => {
    const user = await addUser();
    for (const minutes of [5, 12, 20, 30, 45]) await request(user.id, minutes);
    expect(await resetRequestAllowed(user.id)).toBe(false);
  });

  it("counts each account separately and ignores requests older than an hour", async () => {
    const busy = await addUser();
    const quiet = await addUser();
    for (const minutes of [5, 12, 20, 30, 45]) await request(busy.id, minutes);
    expect(await resetRequestAllowed(quiet.id)).toBe(true);
    const old = await addUser();
    for (const minutes of [70, 80, 90, 100, 110, 120]) await request(old.id, minutes);
    expect(await resetRequestAllowed(old.id)).toBe(true);
  });
});
