import { describe, expect, it } from "vitest";
import { MODULE_LABELS, OWNER_ONLY_PERMISSIONS, PERMISSIONS, ROLES } from "@/db/seed/access-data";

// These guard the rule "a new feature's permission shows up by itself": everything the Roles
// screen and the sync need is demanded from whoever adds a permission.
describe("the permission list", () => {
  it("has unique codes in the form module.action, each with a Thai, Japanese and English name", () => {
    const codes = PERMISSIONS.map((permission) => permission.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const permission of PERMISSIONS) {
      expect(permission.code, permission.code).toMatch(/^[a-z_]+\.[a-z_.]+$/);
      for (const name of [permission.nameTh, permission.nameJa, permission.nameEn]) expect(name.trim().length, permission.code).toBeGreaterThan(2);
    }
  });

  it("has a heading for every module, so the Roles screen never shows a bare code", () => {
    for (const permission of PERMISSIONS) expect(MODULE_LABELS[permission.module], permission.module).toBeDefined();
  });
});

describe("the default roles", () => {
  const codes = new Set<string>(PERMISSIONS.map((permission) => permission.code));
  const role = (code: string) => ROLES.find((item) => item.code === code)!;

  it("only grant permissions that exist", () => {
    for (const item of ROLES) for (const code of item.permissions) expect(codes.has(code), `${item.code}: ${code}`).toBe(true);
  });

  it("give the Owner everything, and keep role management and the Owner-only permissions to the Owner", () => {
    expect(new Set(role("owner").permissions)).toEqual(codes);
    for (const code of OWNER_ONLY_PERMISSIONS) {
      expect(codes.has(code)).toBe(true);
      expect(role("admin").permissions as readonly string[]).not.toContain(code);
      expect(role("staff").permissions as readonly string[]).not.toContain(code);
    }
  });

  it("let Staff sell, look at sales and cancel them, but not touch prices, costs, users or settings", () => {
    const staff = role("staff").permissions as readonly string[];
    expect(staff).toEqual(expect.arrayContaining(["sale.create", "sale.view", "sale.cancel"]));
    for (const code of ["product.price.edit", "product.cost.view", "user.manage", "settings.manage", "role.manage", "customer.create"]) {
      expect(staff).not.toContain(code);
    }
  });
});
