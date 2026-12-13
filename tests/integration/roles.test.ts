import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addUser } from "../support/fixtures";

const session = vi.hoisted(() => ({
  user: null as null | {
    id: string; displayName: string; preferredLanguage: "th" | "ja";
    role: { code: string; nameTh: string; nameJa: string }; permissions: Set<string>;
  },
}));

vi.mock("@/server/auth/session", () => ({
  requireUser: vi.fn(async () => {
    if (!session.user) throw new Error("redirect to login");
    return session.user;
  }),
  hasPermission: (user: { permissions: Set<string> }, code: string) => user.permissions.has(code),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test", "x-forwarded-for": "203.0.113.9" }) }));

import { PERMISSIONS } from "@/db/seed/access-data";
import { loadUserAccess } from "@/server/auth/access";
import { saveRoles } from "@/server/roles/actions";
import { loadRoleMatrix, saveRolePermissions } from "@/server/roles/service";

beforeEach(async () => {
  await resetDatabase();
  session.user = null;
});

const grantsOf = async (role: string) =>
  (await rows<{ code: string }>(
    "select p.code from role_permissions rp join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id where r.code = $1 order by 1", [role],
  )).map((row) => row.code);

describe("loadRoleMatrix", () => {
  it("lists the Owner first, every permission the code defines, and who has what", async () => {
    const matrix = await loadRoleMatrix();
    expect(matrix.roles.map((role) => role.code)[0]).toBe("owner");
    expect(matrix.roles.map((role) => role.code).sort()).toEqual(["admin", "owner", "staff"]);
    expect(matrix.permissions.map((permission) => permission.code)).toEqual(PERMISSIONS.map((permission) => permission.code));
    expect(matrix.permissions.find((permission) => permission.code === "role.manage")).toMatchObject({ ownerOnly: true, nameEn: "Manage roles and permissions" });
    expect(matrix.permissions.find((permission) => permission.code === "order.delete")).toMatchObject({ planned: true });
    expect(matrix.granted.staff).toContain("sale.create");
    expect(matrix.granted.staff).not.toContain("role.manage");
    expect(matrix.granted.owner).toHaveLength(PERMISSIONS.length);
  });

  it("a permission still missing from the database is not offered (it would have nothing to save to)", async () => {
    await run("delete from permissions where code = 'sale.cancel'");
    expect((await loadRoleMatrix()).permissions.map((permission) => permission.code)).not.toContain("sale.cancel");
  });
});

describe("saveRolePermissions", () => {
  it("gives and takes permissions, returns exactly what changed, and the person feels it on the very next request", async () => {
    const staff = (await addUser({ role: "staff" })).id;
    expect((await loadUserAccess(staff))?.permissions.has("tax.manage")).toBe(false);
    expect((await loadUserAccess(staff))?.permissions.has("sale.cancel")).toBe(true);

    const wanted = (await grantsOf("staff")).filter((code) => code !== "sale.cancel").concat("tax.manage");
    const changes = await saveRolePermissions({ staff: wanted });
    expect(changes).toEqual([expect.objectContaining({ roleCode: "staff", granted: ["tax.manage"], revoked: ["sale.cancel"] })]);
    expect((await loadUserAccess(staff))?.permissions.has("tax.manage")).toBe(true);
    expect((await loadUserAccess(staff))?.permissions.has("sale.cancel")).toBe(false);
  });

  it("saving the same boxes again changes nothing", async () => {
    expect(await saveRolePermissions({ staff: await grantsOf("staff"), admin: await grantsOf("admin") })).toEqual([]);
  });

  it("an empty list takes everything from that role", async () => {
    await saveRolePermissions({ staff: [] });
    expect(await grantsOf("staff")).toEqual([]);
    expect(await grantsOf("admin")).not.toEqual([]);
  });

  it("the Owner is never changed, whatever is sent", async () => {
    expect(await saveRolePermissions({ owner: [] })).toEqual([]);
    expect(await grantsOf("owner")).toHaveLength(PERMISSIONS.length);
  });

  it("role management can't be given to anyone but the Owner, so nobody can hand themselves everything", async () => {
    const changes = await saveRolePermissions({ admin: [...(await grantsOf("admin")), "role.manage"] });
    expect(changes).toEqual([]);
    expect(await grantsOf("admin")).not.toContain("role.manage");
  });

  it("unknown permissions and roles are ignored", async () => {
    expect(await saveRolePermissions({ staff: [...(await grantsOf("staff")), "made.up", "x; drop table roles"], nobody: ["sale.view"] })).toEqual([]);
  });

  it("an Admin or Staff user keeps what they have for permissions that were not on the screen", async () => {
    await run("insert into permissions (code, module, name_th, name_ja) values ('legacy.thing', 'legacy', 'x', 'y')");
    await run("insert into role_permissions (role_id, permission_id) select (select id from roles where code = 'staff'), id from permissions where code = 'legacy.thing'");
    await saveRolePermissions({ staff: [] });
    expect(await grantsOf("staff")).toEqual(["legacy.thing"]);
  });
});

async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "owner" });
  session.user = {
    id, displayName: "Someone", preferredLanguage: "th",
    role: { code: "owner", nameTh: "เจ้าของ", nameJa: "オーナー" }, permissions: new Set(permissions),
  };
  return id;
}

const form = (checked: string[], roles = "admin,staff") => {
  const data = new FormData();
  data.set("roles", roles);
  for (const key of checked) data.set(key, "on");
  return data;
};
const attempt = async (data: FormData) => {
  try {
    return await saveRoles({ status: "idle", message: "", fieldErrors: {}, values: {} } as never, data);
  } catch (error) {
    return { redirected: (error as { to?: string }).to };
  }
};

describe("saveRoles", () => {
  it("saves the ticked boxes, writes one audit entry per changed role, and goes back to the screen", async () => {
    const owner = await signIn(["role.manage"]);
    const staffBoxes = (await grantsOf("staff")).filter((code) => code !== "sale.cancel").concat("tax.manage").map((code) => `grant:staff:${code}`);
    const adminBoxes = (await grantsOf("admin")).map((code) => `grant:admin:${code}`);
    expect(await attempt(form([...staffBoxes, ...adminBoxes]))).toEqual({ redirected: "/roles?saved=updated" });
    expect(await grantsOf("staff")).toContain("tax.manage");
    expect(await grantsOf("staff")).not.toContain("sale.cancel");

    const logs = await rows<{ actor_id: string; after_data: { role: string; granted: string | null; revoked: string | null } }>(
      "select actor_id, after_data from audit_logs where action = 'role.permissions_update'");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ actor_id: owner, after_data: { role: "staff", granted: "tax.manage", revoked: "sale.cancel" } });
  });

  it("a role with every box empty is emptied (nothing is sent for it, but the form says which roles it showed)", async () => {
    await signIn(["role.manage"]);
    await attempt(form([], "admin,staff"));
    expect(await grantsOf("staff")).toEqual([]);
    expect(await grantsOf("admin")).toEqual([]);
  });

  it("saying nothing changed says so, and writes nothing", async () => {
    await signIn(["role.manage"]);
    const boxes = [...(await grantsOf("staff")).map((code) => `grant:staff:${code}`), ...(await grantsOf("admin")).map((code) => `grant:admin:${code}`)];
    expect(await attempt(form(boxes))).toEqual({ redirected: "/roles?saved=unchanged" });
    expect(await rows("select 1 from audit_logs where action = 'role.permissions_update'")).toEqual([]);
  });

  it("odd field names are ignored; a forged box for role.manage or for the Owner does nothing", async () => {
    await signIn(["role.manage"]);
    const before = await grantsOf("admin");
    await attempt(form([...before.map((code) => `grant:admin:${code}`), "grant:admin:role.manage", "grant:owner:sale.view", "grant:ADMIN:x", "grant:admin:a b", "grant:::"]));
    expect(await grantsOf("admin")).toEqual(before);
  });

  it("is refused for anyone without role.manage (an Admin can't change their own or Staff permissions)", async () => {
    await signIn(["user.manage", "audit.view"]);
    const before = await grantsOf("staff");
    const result = (await attempt(form(["grant:staff:tax.manage", "grant:admin:role.manage"]))) as { redirected?: string; status?: string };
    expect(result.redirected).toBeUndefined();
    expect(result.status).toBe("error");
    expect(await grantsOf("staff")).toEqual(before);
    expect(await rows("select 1 from audit_logs where action = 'role.permissions_update'")).toEqual([]);
  });
});
