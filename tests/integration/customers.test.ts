import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addCustomer, addGroup } from "../support/fixtures";
import {
  PAGE_SIZE,
  createCustomer,
  getCustomer,
  listCustomers,
  listGroupOptions,
  suggestCustomers,
  updateCustomer,
} from "@/server/customers/service";

let member: string;
let vip: string;
beforeEach(async () => {
  await resetDatabase();
  member = await addGroup("Member");
  vip = await addGroup("VIP");
});

const data = (patch: Record<string, unknown> = {}) => ({
  name: "Somchai",
  phone: null as string | null,
  customerGroupId: member,
  postalCode: null as string | null,
  address: null as string | null,
  note: null as string | null,
  isActive: true,
  ...patch,
});
const filter = (patch: Record<string, unknown> = {}) => ({ q: "", groupId: null, status: "all" as const, page: 1, ...patch });

describe("createCustomer / updateCustomer", () => {
  it("creates a customer and returns what was saved", async () => {
    const result = await createCustomer(data({ phone: "09012345678", note: "regular" }));
    expect(result).toMatchObject({ ok: true, before: null, after: { name: "Somchai", phone: "09012345678", note: "regular", customerGroupId: member } });
  });

  it("allows many customers without a phone but refuses a duplicate phone", async () => {
    expect((await createCustomer(data({ name: "A" }))).ok).toBe(true);
    expect((await createCustomer(data({ name: "B" }))).ok).toBe(true);
    expect((await createCustomer(data({ name: "C", phone: "0901" }))).ok).toBe(true);
    expect(await createCustomer(data({ name: "D", phone: "0901" }))).toEqual({ ok: false, error: "duplicate_phone" });
  });

  it("refuses an unknown customer group", async () => {
    expect(await createCustomer(data({ customerGroupId: "00000000-0000-4000-8000-000000000000" }))).toEqual({ ok: false, error: "invalid_group" });
  });

  it("updates, reporting before and after (so a group change can be audited)", async () => {
    const created = await createCustomer(data({ phone: "0901" }));
    if (!created.ok) throw new Error("setup failed");
    const result = await updateCustomer(created.after.id, data({ customerGroupId: vip, isActive: false, phone: "0901" }));
    expect(result).toMatchObject({
      ok: true,
      before: { customerGroupId: member, isActive: true },
      after: { customerGroupId: vip, isActive: false },
    });
  });

  it("an update can't take another customer's phone, or a missing customer", async () => {
    await createCustomer(data({ name: "A", phone: "0901" }));
    const b = await createCustomer(data({ name: "B", phone: "0902" }));
    if (!b.ok) throw new Error("setup failed");
    expect(await updateCustomer(b.after.id, data({ name: "B", phone: "0901" }))).toEqual({ ok: false, error: "duplicate_phone" });
    expect(await updateCustomer("00000000-0000-4000-8000-000000000000", data())).toEqual({ ok: false, error: "not_found" });
  });

  it("getCustomer returns the form fields and the last-updated time", async () => {
    const created = await createCustomer(data({ name: "Somchai" }));
    if (!created.ok) throw new Error("setup failed");
    const customer = await getCustomer(created.after.id);
    expect(customer).toMatchObject({ name: "Somchai", customerGroupId: member, isActive: true });
    expect(customer?.updatedAt).toEqual(expect.any(String));
    expect(await getCustomer("00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("listCustomers", () => {
  it("returns only what the list shows, sorted by name, with the group name", async () => {
    await addCustomer({ name: "Bee", groupId: vip });
    await addCustomer({ name: "alice", groupId: member, phone: "0901" });
    const { rows, total } = await listCustomers(filter());
    expect(total).toBe(2);
    expect(rows.map((r) => [r.name, r.groupName])).toEqual([["alice", "Member"], ["Bee", "VIP"]]);
    expect(Object.keys(rows[0]).sort()).toEqual(["groupName", "id", "isActive", "name", "phone"]);
  });

  it("filters by group and status and paginates", async () => {
    await addCustomer({ name: "A", groupId: vip });
    await addCustomer({ name: "B", groupId: member });
    await addCustomer({ name: "C", groupId: member, active: false });
    expect((await listCustomers(filter({ groupId: vip }))).rows.map((r) => r.name)).toEqual(["A"]);
    expect((await listCustomers(filter({ status: "inactive" }))).rows.map((r) => r.name)).toEqual(["C"]);
    expect((await listCustomers(filter({ status: "active" }))).total).toBe(2);
    for (let i = 0; i < PAGE_SIZE; i++) await addCustomer({ name: `Z${String(i).padStart(2, "0")}`, groupId: member });
    expect((await listCustomers(filter({ page: 2 }))).rows.length).toBeGreaterThan(0);
  });

  it("finds by name or phone, ignoring case, spaces, hyphens and full-width digits", async () => {
    await addCustomer({ name: "สมชาย ใจดี", groupId: member, phone: "09012345678" });
    await addCustomer({ name: "田中 太郎", groupId: vip, phone: "08099991111" });
    const names = async (q: string) => (await listCustomers(filter({ q }))).rows.map((r) => r.name);
    expect(await names("สมชาย")).toEqual(["สมชาย ใจดี"]);
    expect(await names("สม ชาย")).toEqual(["สมชาย ใจดี"]);
    expect(await names("0901234")).toEqual(["สมชาย ใจดี"]);
    expect(await names("090-1234")).toEqual(["สมชาย ใจดี"]);
    expect(await names("０８０９９９９")).toEqual(["田中 太郎"]);
    expect(await names("田中")).toEqual(["田中 太郎"]);
    expect(await names("zzz")).toEqual([]);
  });

  it("a one-digit phone search doesn't match everything", async () => {
    await addCustomer({ name: "A", groupId: member, phone: "0901" });
    expect((await listCustomers(filter({ q: "9" }))).rows).toEqual([]);
  });
});

describe("suggestCustomers", () => {
  it("returns active customers only, at most 8, with just the popup's fields", async () => {
    await addCustomer({ name: "Active Ann", groupId: vip, phone: "0901" });
    await addCustomer({ name: "Gone Ann", groupId: vip, active: false });
    for (let i = 0; i < 9; i++) await addCustomer({ name: `Bob ${i}`, groupId: member });
    const ann = await suggestCustomers("ann");
    expect(ann.map((c) => c.name)).toEqual(["Active Ann"]);
    expect(Object.keys(ann[0]).sort()).toEqual(["groupName", "id", "name", "phone"]);
    expect(await suggestCustomers("bob")).toHaveLength(8);
    expect(await suggestCustomers("")).toEqual([]);
  });
});

describe("listGroupOptions", () => {
  it("lists groups by name for the form", async () => {
    expect((await listGroupOptions()).map((g) => g.name)).toEqual(["Member", "VIP"]);
  });
});

describe("delivery address", () => {
  it("is saved with the customer, changed later, and cleared", async () => {
    const created = await createCustomer(data({ postalCode: "290-0051", address: "千葉県市原市君塚2-13-11" }));
    if (!created.ok) throw new Error("setup failed");
    expect(created.after).toMatchObject({ postalCode: "290-0051", address: "千葉県市原市君塚2-13-11" });
    const moved = await updateCustomer(created.after.id, data({ postalCode: "100-0001", address: "東京都千代田区" }));
    expect(moved).toMatchObject({ ok: true, before: { postalCode: "290-0051" }, after: { postalCode: "100-0001", address: "東京都千代田区" } });
    const cleared = await updateCustomer(created.after.id, data());
    expect(cleared).toMatchObject({ ok: true, after: { postalCode: null, address: null } });
  });

  it("the database refuses a malformed postal code or a blank address", async () => {
    await expect(rows("insert into customers (name, customer_group_id, postal_code) values ('x', $1, '12345')", [member])).rejects.toThrow(/postal_code_check/);
    await expect(rows("insert into customers (name, customer_group_id, address) values ('x', $1, '   ')", [member])).rejects.toThrow(/address_check/);
  });
});
