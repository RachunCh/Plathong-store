import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { PERMISSIONS, ROLES } from "@/db/seed/access-data";
import { accessNeedsSync, syncAccessData } from "@/db/seed/sync-access";
import { syncAccessAtStartup } from "@/server/access-startup";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addUser } from "../support/fixtures";

const sync = () => db.transaction((tx) => syncAccessData(tx));
const grantsOf = async (role: string) =>
  (await rows<{ code: string }>(
    "select p.code from role_permissions rp join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id where r.code = $1 order by 1", [role],
  )).map((row) => row.code);
const defaults = (role: string) => [...ROLES.find((item) => item.code === role)!.permissions].sort();

beforeEach(async () => {
  await resetDatabase();
});

describe("syncing permissions with the code", () => {
  it("a database that is up to date needs nothing, and syncing changes nothing", async () => {
    await sync();
    expect(await accessNeedsSync(db)).toBe(false);
    const before = await rows("select count(*)::int n from role_permissions");
    expect((await sync()).added).toEqual([]);
    expect(await rows("select count(*)::int n from role_permissions")).toEqual(before);
  });

  it("an empty database gets every permission, the built-in roles and their default grants", async () => {
    await run("delete from role_permissions");
    await run("delete from permissions");
    expect(await accessNeedsSync(db)).toBe(true);
    const { added } = await sync();
    expect(added.sort()).toEqual(PERMISSIONS.map((permission) => permission.code).sort());
    expect(await grantsOf("owner")).toEqual(PERMISSIONS.map((permission) => permission.code).sort());
    expect(await grantsOf("admin")).toEqual(defaults("admin"));
    expect(await grantsOf("staff")).toEqual(defaults("staff"));
  });

  it("a NEW permission (a new feature) is added with its default grants, so Staff get it and nothing needs running by hand", async () => {
    await run("delete from permissions where code = 'sale.cancel'"); // as on a database from before the feature existed
    expect(await accessNeedsSync(db)).toBe(true);
    expect((await sync()).added).toEqual(["sale.cancel"]);
    expect(await grantsOf("staff")).toContain("sale.cancel");
    expect(await grantsOf("admin")).toContain("sale.cancel");
    expect(await grantsOf("owner")).toContain("sale.cancel");
    expect(await accessNeedsSync(db)).toBe(false);
  });

  it("what an Owner changed on the Roles screen is never reset: an existing permission taken from Staff stays taken", async () => {
    await run("delete from role_permissions where role_id = (select id from roles where code = 'staff') and permission_id = (select id from permissions where code = 'sale.cancel')");
    await sync();
    expect(await grantsOf("staff")).not.toContain("sale.cancel");
    // And one given to Staff that is not a default stays too.
    await run("insert into role_permissions (role_id, permission_id) select (select id from roles where code = 'staff'), id from permissions where code = 'tax.manage'");
    await sync();
    expect(await grantsOf("staff")).toContain("tax.manage");
  });

  it("the Owner always gets every permission back, however it went missing", async () => {
    await run("delete from role_permissions where role_id = (select id from roles where code = 'owner') and permission_id in (select id from permissions where code in ('audit.view', 'sale.view'))");
    expect(await accessNeedsSync(db)).toBe(true);
    await sync();
    expect(await grantsOf("owner")).toHaveLength(PERMISSIONS.length);
  });

  it("a permission that no longer exists in the code is removed with its grants", async () => {
    await run("insert into permissions (code, module, name_th, name_ja) values ('old.feature', 'old', 'x', 'y')");
    await run("insert into role_permissions (role_id, permission_id) select (select id from roles where code = 'staff'), id from permissions where code = 'old.feature'");
    expect(await accessNeedsSync(db)).toBe(true);
    await sync();
    expect(await rows("select 1 from permissions where code = 'old.feature'")).toEqual([]);
    expect(await rows("select 1 from role_permissions rp join permissions p on p.id = rp.permission_id where p.code = 'old.feature'")).toEqual([]);
  });

  it("two servers starting at the same moment do no harm", async () => {
    await run("delete from role_permissions");
    await run("delete from permissions");
    await Promise.all([sync(), sync(), sync()]);
    expect(await rows("select count(*)::int n from permissions")).toEqual([{ n: PERMISSIONS.length }]);
    expect(await grantsOf("staff")).toEqual(defaults("staff"));
  });

  it("keeps names up to date", async () => {
    await run("update permissions set name_th = 'old name' where code = 'sale.cancel'");
    await sync();
    expect((await rows<{ name_th: string }>("select name_th from permissions where code = 'sale.cancel'"))[0].name_th).toBe(
      PERMISSIONS.find((permission) => permission.code === "sale.cancel")!.nameTh,
    );
  });
});

describe("the start-up sync (what the server runs when it boots)", () => {
  it("brings a database from before a feature up to date by itself", async () => {
    await run("delete from permissions where code in ('sale.cancel', 'customer.create')");
    expect(await accessNeedsSync(db)).toBe(true);
    await syncAccessAtStartup();
    expect(await accessNeedsSync(db)).toBe(false);
    expect(await grantsOf("staff")).toContain("sale.cancel");
    expect(await grantsOf("staff")).not.toContain("customer.create");
    expect(await grantsOf("admin")).toContain("customer.create");
  });

  it("does nothing when everything is already in place", async () => {
    const before = await rows("select count(*)::int n from role_permissions");
    await syncAccessAtStartup();
    expect(await rows("select count(*)::int n from role_permissions")).toEqual(before);
  });

  it("never stops the server from starting: a database it can't reach is only logged", async () => {
    const url = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgres://nobody:wrong@127.0.0.1:1/none?sslmode=disable";
    try {
      await expect(syncAccessAtStartup()).resolves.toBeUndefined();
    } finally {
      process.env.DATABASE_URL = url;
    }
  });
});

describe("the Owner always has everything", () => {
  it("even a permission the database does not have yet (a new feature before the sync ran)", async () => {
    const { loadUserAccess } = await import("@/server/auth/access");
    const owner = (await addUser({ role: "owner" })).id;
    const staff = (await addUser({ role: "staff" })).id;
    await run("delete from permissions where code = 'sale.cancel'");
    expect((await loadUserAccess(owner))?.permissions.has("sale.cancel")).toBe(true);
    expect((await loadUserAccess(owner))?.permissions.size).toBe(PERMISSIONS.length);
    expect((await loadUserAccess(staff))?.permissions.has("sale.cancel")).toBe(false); // others only get what is in the database
  });
});
