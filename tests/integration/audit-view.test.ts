import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addUser } from "../support/fixtures";
import { AUDIT_PAGE_SIZE, listActorOptions, listAuditLog } from "@/server/audit-view/service";
import { parseAuditFilter } from "@/server/audit-view/filter";

beforeEach(resetDatabase);

async function log(options: {
  action: string;
  actorId?: string | null;
  at?: string;
  before?: unknown;
  after?: unknown;
  entityId?: string;
}) {
  await rows(
    `insert into audit_logs (action, entity_type, entity_id, actor_id, before_data, after_data, created_at)
     values ($1, split_part($1, '.', 1), $2, $3::uuid, $4::jsonb, $5::jsonb, coalesce($6::timestamptz, now()))`,
    [
      options.action, options.entityId ?? null, options.actorId ?? null,
      options.before === undefined ? null : JSON.stringify(options.before),
      options.after === undefined ? null : JSON.stringify(options.after),
      options.at ?? null,
    ],
  );
}

const list = (params: Parameters<typeof parseAuditFilter>[0] = {}, page = 1) => listAuditLog(parseAuditFilter(params, page));
const actions = async (params: Parameters<typeof parseAuditFilter>[0] = {}) => (await list(params)).rows.map((row) => row.action);

describe("listAuditLog", () => {
  it("shows the newest first, with the person's name", async () => {
    const boss = await addUser({ name: "Somchai", role: "owner" });
    await log({ action: "product.create", actorId: boss.id, at: "2026-12-01T01:00:00Z" });
    await log({ action: "product.update", actorId: boss.id, at: "2026-12-02T01:00:00Z" });
    await log({ action: "auth.login_failed", after: { email: "x@y.z" }, at: "2026-12-03T01:00:00Z" });
    const { rows: result } = await list();
    expect(result.map((row) => row.action)).toEqual(["auth.login_failed", "product.update", "product.create"]);
    expect(result[0].actorName).toBeNull();
    expect(result[1].actorName).toBe("Somchai");
    expect(result[0].afterData).toEqual({ email: "x@y.z" });
  });

  it("filters by area, and 'customer' does not include 'customer_group'", async () => {
    await log({ action: "customer.create" });
    await log({ action: "customer_group.create" });
    await log({ action: "product.create" });
    await log({ action: "auth.login_denied" });
    expect(await actions({ area: "customer" })).toEqual(["customer.create"]);
    expect(await actions({ area: "customer_group" })).toEqual(["customer_group.create"]);
    expect(await actions({ area: "auth" })).toEqual(["auth.login_denied"]);
    expect((await actions()).length).toBe(4);
  });

  it("filters by person, and by 'nobody signed in'", async () => {
    const a = await addUser({ name: "A" });
    const b = await addUser({ name: "B" });
    await log({ action: "product.create", actorId: a.id });
    await log({ action: "product.update", actorId: b.id });
    await log({ action: "auth.login_failed" });
    expect(await actions({ actor: a.id })).toEqual(["product.create"]);
    expect(await actions({ actor: "none" })).toEqual(["auth.login_failed"]);
  });

  it("days are Japan days: 00:00 to 23:59 in Tokyo, both ends included", async () => {
    // 2026-12-05 00:00 Tokyo = 2026-12-04T15:00Z
    await log({ action: "a.before", at: "2026-12-04T14:59:59Z" });
    await log({ action: "a.first", at: "2026-12-04T15:00:00Z" });
    await log({ action: "a.last", at: "2026-12-05T14:59:59Z" });
    await log({ action: "a.after", at: "2026-12-05T15:00:00Z" });
    expect(await actions({ from: "2026-12-05", to: "2026-12-05" })).toEqual(["a.last", "a.first"]);
    expect(await actions({ from: "2026-12-05" })).toEqual(["a.after", "a.last", "a.first"]);
    expect(await actions({ to: "2026-12-04" })).toEqual(["a.before"]);
  });

  it("searches action, subject data, entity id and the person's name, and treats % and _ as plain text", async () => {
    const boss = await addUser({ name: "Somchai" });
    await log({ action: "product.update", after: { sku: "PT-000123" }, actorId: boss.id });
    await log({ action: "auth.login_failed", after: { email: "mallory@evil.test" } });
    await log({ action: "customer.create", entityId: "abc-entity-id" });
    expect(await actions({ q: "pt-000123" })).toEqual(["product.update"]);
    expect(await actions({ q: "mallory" })).toEqual(["auth.login_failed"]);
    expect(await actions({ q: "abc-entity" })).toEqual(["customer.create"]);
    expect(await actions({ q: "somchai" })).toEqual(["product.update"]);
    expect(await actions({ q: "%" })).toEqual([]);
    // "_" is an ordinary character here, not "any one character": only the entry whose text
    // really contains an underscore is found.
    expect(await actions({ q: "_" })).toEqual(["auth.login_failed"]);
    expect(await actions({ q: "'; drop table audit_logs; --" })).toEqual([]);
  });

  it("combines filters", async () => {
    const a = await addUser({ name: "A" });
    await log({ action: "product.create", actorId: a.id, at: "2026-12-05T03:00:00Z", after: { sku: "X1" } });
    await log({ action: "product.create", actorId: a.id, at: "2026-11-05T03:00:00Z", after: { sku: "X1" } });
    await log({ action: "customer.create", actorId: a.id, at: "2026-12-05T03:00:00Z", after: { sku: "X1" } });
    expect(await actions({ area: "product", actor: a.id, from: "2026-12-01", q: "x1" })).toEqual(["product.create"]);
  });

  it("pages through the log without gaps or repeats, and knows when it ends", async () => {
    await rows(
      `insert into audit_logs (action, entity_type, created_at)
       select 'a.n' || g, 'a', now() - make_interval(secs => g) from generate_series(1, $1::int) g`,
      [AUDIT_PAGE_SIZE * 2 + 5],
    );
    const first = await list({}, 1);
    const second = await list({}, 2);
    const third = await list({}, 3);
    expect([first.hasMore, second.hasMore, third.hasMore]).toEqual([true, true, false]);
    const ids = [...first.rows, ...second.rows, ...third.rows].map((row) => row.id);
    expect(ids).toHaveLength(AUDIT_PAGE_SIZE * 2 + 5);
    expect(new Set(ids).size).toBe(ids.length);
    expect((await list({}, 4)).rows).toEqual([]);
  });

  it("an exactly full last page does not promise another one", async () => {
    await rows(
      `insert into audit_logs (action, entity_type) select 'a.x', 'a' from generate_series(1, $1::int)`,
      [AUDIT_PAGE_SIZE],
    );
    expect((await list()).hasMore).toBe(false);
  });

  it("entries with the same time still come out in a stable order", async () => {
    await rows(`insert into audit_logs (action, entity_type, created_at) select 'a.x', 'a', '2026-12-01T00:00:00Z' from generate_series(1, 40)`);
    const ids = [...(await list({}, 1)).rows, ...(await list({}, 2)).rows].map((row) => row.id);
    expect(new Set(ids).size).toBe(40);
  });
});

describe("listActorOptions", () => {
  it("lists people, active ones first", async () => {
    await addUser({ name: "Zed" });
    await addUser({ name: "Gone", active: false });
    await addUser({ name: "Amy" });
    expect((await listActorOptions()).map((option) => option.name)).toEqual(["Amy", "Zed", "Gone"]);
  });
});

describe("the log can't be changed", () => {
  it("rejects updates and deletes", async () => {
    await log({ action: "product.create" });
    await expect(rows("update audit_logs set action = 'x'")).rejects.toThrow();
    await expect(rows("delete from audit_logs")).rejects.toThrow();
  });

  it("leaves out successful sign-ins and sign-outs written before they were switched off", async () => {
    await log({ action: "auth.login" });
    await log({ action: "auth.logout" });
    await log({ action: "auth.login_failed" });
    expect(await actions()).toEqual(["auth.login_failed"]);
    expect(await actions({ area: "auth" })).toEqual(["auth.login_failed"]);
  });
});