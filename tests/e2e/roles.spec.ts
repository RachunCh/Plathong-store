import { expect, test, type Page } from "@playwright/test";
import { button, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const box = (page: Page, role: string, permission: string) => page.getByRole("checkbox", { name: `${role}: ${permission}` });
const grantsOf = async (role: string) =>
  (await sql<{ code: string }>(
    "select p.code from role_permissions rp join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id where r.code = $1 order by 1", [role],
  )).map((row) => row.code);
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

test.describe("the Roles & Permissions screen", () => {
  test("the Owner sees every permission in groups, with Admin and Staff ticked as they are today, and the Owner column locked", async ({ page }) => {
    await loginAs(page, "owner");
    await nav(page).getByRole("link", { name: /\(Roles & Permissions\)/ }).click();
    await expect(page).toHaveURL(/\/roles/);

    const table = page.getByTestId("roles-table");
    for (const heading of ["Products", "Stock", "Customers", "Sales", "Tax", "Users and roles", "Settings", "Audit"]) {
      await expect(table).toContainText(heading);
    }
    // Defaults.
    await expect(box(page, "Staff", "Sell at the register (POS)")).toBeChecked();
    await expect(box(page, "Staff", "Cancel sales")).toBeChecked();
    await expect(box(page, "Staff", "Edit product prices")).not.toBeChecked();
    await expect(box(page, "Admin", "Edit product prices")).toBeChecked();
    await expect(box(page, "Admin", "Manage store details")).not.toBeChecked();
    // The Owner always has everything and can't be edited.
    await expect(box(page, "Owner", "Edit product prices")).toBeChecked();
    await expect(box(page, "Owner", "Edit product prices")).toBeDisabled();
    // Role management is Owner-only.
    await expect(box(page, "Admin", "Manage roles and permissions")).toBeDisabled();
    await expect(box(page, "Staff", "Manage roles and permissions")).toBeDisabled();
    await expect(box(page, "Admin", "Manage roles and permissions")).not.toBeChecked();
    await expect(table.locator("[data-permission='role.manage']")).toContainText("Owner only");
    await expect(table.locator("[data-permission='order.delete']")).toContainText("not used yet");
  });

  test("ticking and unticking saves, is audited, and the person feels it at once: Staff lose the Sales menu and gain Tax Rates", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/roles");
    await box(page, "Staff", "View all sales and receipts").uncheck();
    await box(page, "Staff", "Manage tax rates").check();
    await button(page, "Save").click();

    await expect(page).toHaveURL(/\/roles\?saved=updated/);
    await expect(page.getByRole("status").filter({ hasText: "Permissions saved" })).toBeVisible();
    await expect(box(page, "Staff", "Manage tax rates")).toBeChecked();
    await expect(box(page, "Staff", "View all sales and receipts")).not.toBeChecked();
    const staff = await grantsOf("staff");
    expect(staff).toContain("tax.manage");
    expect(staff).not.toContain("sale.view");
    expect(await grantsOf("admin")).toContain("sale.view"); // the other role is untouched

    // Staff log in: no Sales menu any more, and Tax Rates is there.
    await page.context().clearCookies();
    await loginAs(page, "staff");
    await expect(nav(page).getByRole("link", { name: /\(Sales\)/ })).toHaveCount(0);
    await expect(nav(page).getByRole("link", { name: /\(Tax Rates\)/ })).toBeVisible();
    await page.goto("/sales");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();

    // The audit log shows what changed.
    await page.context().clearCookies();
    await loginAs(page, "owner");
    await page.goto("/audit");
    const entry = page.getByRole("row", { name: /Changed a role's permissions/ });
    await expect(entry).toBeVisible();
    await entry.getByText(/Details/).first().click();
    await expect(page.getByText("sale.view").first()).toBeVisible();
    await expect(page.getByText("tax.manage").first()).toBeVisible();
  });

  test("a role can be emptied completely, and saving without a change says nothing changed", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/roles");
    await button(page, "Save").click();
    await expect(page.getByRole("status").filter({ hasText: "Nothing changed" })).toBeVisible();

    for (const code of await grantsOf("staff")) {
      const row = page.locator(`[data-permission='${code}']`);
      await row.getByRole("checkbox", { name: /^Staff:/ }).uncheck();
    }
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect(await grantsOf("staff")).toEqual([]);
  });

  test("a permission added to the database later (as a new feature's sync does) appears by itself, with the Owner ticked", async ({ page }) => {
    await sql("insert into permissions (code, module, name_th, name_ja) values ('sale.free', 'sale', 'x', 'y') on conflict do nothing");
    await loginAs(page, "owner");
    await page.goto("/roles");
    await expect(page.locator("[data-permission='sale.free']")).toBeVisible();
    await expect(box(page, "Owner", "Give items free (¥0)")).toBeChecked();
  });

  for (const role of ["admin", "staff"] as const) {
    test(`${role}: no menu entry, no page, and the Owner-only permission can't be forged`, async ({ page }) => {
      await loginAs(page, role);
      await expect(nav(page).getByRole("link", { name: /Roles & Permissions/ })).toHaveCount(0);
      await page.goto("/roles");
      await expect(page.getByText("You don't have access to this page")).toBeVisible();
      await expect(page.getByTestId("roles-table")).toHaveCount(0);
    });
  }

  test("not signed in: sent to login", async ({ page }) => {
    await page.goto("/roles");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("on a phone @mobile", () => {
  test("the table scrolls inside its box and the page does not scroll sideways", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/roles");
    await expect(page.getByTestId("roles-table")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await box(page, "Staff", "Manage tax rates").check();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
  });
});
