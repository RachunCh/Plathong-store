import { expect, test, type Page } from "@playwright/test";
import { addProduct, loginAs, reset } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });
const section = (page: Page, name: RegExp) => nav(page).getByRole("button", { name });
const entry = (page: Page, name: RegExp) => nav(page).getByRole("link", { name });

test.describe("the grouped menu", () => {
  test("Dashboard, POS and Sales stand alone; the rest sit in sections that are all open to begin with", async ({ page }) => {
    await loginAs(page, "owner");
    await expect(entry(page, /\(Dashboard\)/)).toBeVisible();
    await expect(entry(page, /\(POS\)/)).toBeVisible();
    await expect(entry(page, /\(Sales\)$/)).toBeVisible();
    for (const name of [/\(Reports\)/, /\(Products\)/, /\(Customers\)/, /\(Settings\)/]) {
      await expect(section(page, name)).toHaveAttribute("aria-expanded", "true");
    }
    for (const name of [/\(Sales\)$/, /\(Sales Report\)/, /\(Profit Report\)/, /\(Categories\)/, /\(Pack Names\)/, /\(Customer Groups\)/, /\(Tax Rates\)/, /\(Store Details\)/, /\(Users\)/, /\(Roles & Permissions\)/, /\(Audit Log\)/]) {
      await expect(entry(page, name)).toBeVisible();
    }
  });

  test("a section can be folded and the choice is remembered; the section of the page you open is shown", async ({ page }) => {
    await loginAs(page, "owner");
    await section(page, /Settings/).click();
    await expect(section(page, /Settings/)).toHaveAttribute("aria-expanded", "false");
    await expect(entry(page, /\(Audit Log\)/)).toHaveCount(0);
    await expect(entry(page, /\(Users\)/)).toHaveCount(0);

    await page.reload();
    await expect(section(page, /Settings/)).toHaveAttribute("aria-expanded", "false");
    await expect(entry(page, /\(Audit Log\)/)).toHaveCount(0);

    // Going to a page in the folded section opens it, so the current page is never hidden.
    await page.goto("/audit");
    await expect(entry(page, /\(Audit Log\)/)).toHaveAttribute("aria-current", "page");
    await expect(section(page, /Settings/)).toHaveAttribute("aria-expanded", "true");
  });

  test("a folded section still shows the red count of what needs attention", async ({ page }) => {
    await addProduct({ sku: "OUT", stock: 0, threshold: 5 });
    await loginAs(page, "admin");
    await expect(entry(page, /\(Products\)/).getByLabel(/need attention/)).toBeVisible();
    await section(page, /\(Products\)/).click();
    await expect(section(page, /\(Products\)/).getByText("1")).toBeVisible();
  });

  test("people see only the sections they can use: Staff have no Settings section, and a section with one entry is just that entry", async ({ page }) => {
    await loginAs(page, "staff");
    await expect(section(page, /Settings/)).toHaveCount(0);
    await expect(entry(page, /\(Users\)/)).toHaveCount(0);
    await expect(entry(page, /\(POS\)/)).toBeVisible();
    // Staff can view products and customers but those sections have one visible entry each.
    await expect(section(page, /\(Customers\)/)).toHaveCount(0);
    await expect(entry(page, /\(Customers\)$/)).toBeVisible();
  });
});
