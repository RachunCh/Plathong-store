import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addCustomer, addGroup, addUser } from "../support/fixtures";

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

import { saveCustomer } from "@/server/customers/actions";

async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "staff" });
  session.user = {
    id, displayName: "Someone", preferredLanguage: "th",
    role: { code: "staff", nameTh: "พนักงาน", nameJa: "スタッフ" }, permissions: new Set(permissions),
  };
}

let groupId: string;
beforeEach(async () => {
  await resetDatabase();
  session.user = null;
  groupId = await addGroup("Retail");
});

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ name: "Somchai", customerGroupId: groupId, isActive: "on", ...values })) data.set(key, value);
  return data;
};

const attempt = async (data: FormData) => {
  try {
    return await saveCustomer({ status: "idle", message: "", fieldErrors: {}, values: {} } as never, data);
  } catch (error) {
    return { redirected: (error as { to?: string }).to };
  }
};

const count = async () => (await rows<{ n: number }>("select count(*)::int n from customers"))[0].n;

describe("who can add and edit customers", () => {
  it("Staff (customer.manage only) cannot add a customer, even by sending the form directly", async () => {
    await signIn(["customer.view", "customer.manage"]);
    const result = (await attempt(form({}))) as { status?: string; redirected?: string };
    expect(result.redirected).toBeUndefined();
    expect(result.status).toBe("error");
    expect(await count()).toBe(0);
    expect(await rows("select 1 from audit_logs where action = 'customer.create'")).toHaveLength(0);
  });

  it("Staff can edit an existing customer, including the optional address", async () => {
    const id = await addCustomer({ name: "Old", groupId });
    await signIn(["customer.view", "customer.manage"]);
    expect(await attempt(form({ id, name: "New", postalCode: "2900051", address: "千葉県市原市" }))).toEqual({ redirected: "/customers?saved=updated" });
    expect((await rows("select name, postal_code, address from customers"))[0]).toEqual({ name: "New", postal_code: "290-0051", address: "千葉県市原市" });
  });

  it("Owner / Admin (customer.create) can add one, with or without an address", async () => {
    await signIn(["customer.view", "customer.manage", "customer.create"]);
    expect(await attempt(form({}))).toEqual({ redirected: "/customers?saved=created" });
    expect(await attempt(form({ name: "With address", postalCode: "290-0051", address: "千葉県" }))).toEqual({ redirected: "/customers?saved=created" });
    expect(await count()).toBe(2);
  });

  it("customer.create alone does not allow editing", async () => {
    const id = await addCustomer({ name: "Old", groupId });
    await signIn(["customer.create"]);
    const result = (await attempt(form({ id, name: "Hacked" }))) as { redirected?: string };
    expect(result.redirected).toBeUndefined();
    expect((await rows("select name from customers"))[0]).toEqual({ name: "Old" });
  });
});
