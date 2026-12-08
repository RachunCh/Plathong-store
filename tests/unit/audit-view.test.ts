import { describe, expect, it } from "vitest";
import { actionLabel, changesOf, subjectOf, typedEmailOf } from "@/server/audit-view/describe";
import { parseAuditFilter } from "@/server/audit-view/filter";

describe("action labels", () => {
  it("say what happened in the user's language, English second", () => {
    expect(actionLabel("product.update", "th")).toBe("แก้ไขสินค้า (Edited a product)");
    expect(actionLabel("auth.login_failed", "ja")).toBe("ログイン失敗 (Failed sign-in)");
  });

  it("show an action nobody described yet under its code, never hide it", () => {
    expect(actionLabel("sale.refund", "th")).toBe("sale.refund");
  });
});

describe("changesOf", () => {
  it("lists only the fields that differ, with before and after", () => {
    const changes = changesOf({ sku: "A", standardPrice: 100, note: null }, { sku: "A", standardPrice: 120, note: "x" }, "th", true);
    expect(changes).toEqual([
      { field: "ราคามาตรฐาน (Standard price)", from: "100", to: "120" },
      { field: "หมายเหตุ (Note)", from: null, to: "x" },
    ]);
  });

  it("lists every field of a new record (no 'before')", () => {
    expect(changesOf(null, { sku: "A", isActive: true }, "ja", true).map((c) => [c.from, c.to])).toEqual([[null, "A"], [null, "✓"]]);
  });

  it("formats booleans, nested data and long values; a reorder shows how many", () => {
    const [prices] = changesOf({ groupPrices: [] }, { groupPrices: [{ customerGroupId: "g", price: 90 }] }, "th", true);
    expect(prices.to).toBe('[{"customerGroupId":"g","price":90}]');
    const [long] = changesOf({}, { note: undefined, extra: { text: "x".repeat(500) } }, "th", true);
    expect(long.to!.length).toBeLessThanOrEqual(161);
    expect(changesOf({ order: ["a", "b"] }, { order: ["b", "a", "c"] }, "th", true)[0].to).toBe("3");
  });

  it("never shows anything that looks like a secret", () => {
    const changes = changesOf({}, { password: "hunter2", accessToken: "t", apiKey: "k", secretNote: "s", otp: "1", sku: "A" }, "th", true);
    expect(changes.map((c) => c.field)).toEqual(["SKU (SKU)"]);
    expect(JSON.stringify(changes)).not.toContain("hunter2");
  });

  it("hides the cost price from people who may not see it", () => {
    const before = { costPrice: 80 };
    const after = { costPrice: 95 };
    expect(changesOf(before, after, "th", true)[0]).toMatchObject({ from: "80", to: "95" });
    const hidden = changesOf(before, after, "th", false)[0];
    expect(hidden).toMatchObject({ from: "•••", to: "•••" });
    expect(JSON.stringify(hidden)).not.toMatch(/80|95/);
  });

  it("ignores things that are not records", () => {
    expect(changesOf(null, null, "th", true)).toEqual([]);
    expect(changesOf("text", [1, 2], "th", true)).toEqual([]);
  });
});

describe("subject and typed email", () => {
  it("names what the entry is about", () => {
    expect(subjectOf({ sku: "OLD" }, { sku: "NEW" })).toBe("NEW");
    expect(subjectOf({ nameTh: "ก" }, {})).toBe("ก");
    expect(subjectOf(null, { fileName: "stock.csv" })).toBe("stock.csv");
    expect(subjectOf(null, { rows: 3 })).toBeNull();
  });

  it("reads the email typed in a failed sign-in", () => {
    expect(typedEmailOf({ email: "who@x.test" })).toBe("who@x.test");
    expect(typedEmailOf(null)).toBeNull();
  });
});

describe("audit filters from the browser", () => {
  const UUID = "5b0a1f0e-1d6c-4c1b-8a39-0d2f3a4b5c6d";

  it("accepts known values", () => {
    expect(parseAuditFilter({ q: " sku ", area: "product", actor: UUID, from: "2026-12-01", to: "2026-12-31" }, 2)).toEqual({
      q: "sku", area: "product", actor: UUID, from: "2026-12-01", to: "2026-12-31", page: 2,
    });
    expect(parseAuditFilter({ actor: "none" }).actor).toBe("none");
  });

  it("drops anything unknown or malformed", () => {
    const filter = parseAuditFilter({ q: "x".repeat(500), area: "drop table", actor: "'; --", from: "2026-13-45", to: "tomorrow" });
    expect(filter).toMatchObject({ area: null, actor: null, from: null, to: null, page: 1 });
    expect(filter.q).toHaveLength(100);
    expect(parseAuditFilter({ from: "2026-02-30" }).from).toBeNull(); // no such day
    expect(parseAuditFilter({ from: "2028-02-29" }).from).toBe("2028-02-29"); // leap day
  });

  it("copes with missing values", () => {
    expect(parseAuditFilter({})).toEqual({ q: "", area: null, actor: null, from: null, to: null, page: 1 });
  });
});
