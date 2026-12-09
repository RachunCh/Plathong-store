import { expect, test, type Page } from "@playwright/test";
import { button, expectMessage, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const field = (page: Page, label: RegExp) => page.getByLabel(label);
const stored = async () =>
  (await sql<Record<string, string | null>>("select company_name_ja, phone, t_number, postal_code from store_settings"))[0];

test.describe("store details", () => {
  test("the owner sees the confirmed details, changes them, and the change is audited", async ({ page }) => {
    await loginAs(page, "owner");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: /\(Store Details\)/ }).click();
    await expect(page).toHaveURL(/\/settings/);

    await expect(field(page, /Company name, Japanese/)).toHaveValue("株式会社 プラトーン・アジアンフード");
    await expect(field(page, /\(T-number\)/)).toHaveValue("T9040001055774");
    await expect(field(page, /Postal code/)).toHaveValue("290-0051");

    await field(page, /Phone/).fill("0436 23 9999");
    await field(page, /\(T-number\)/).fill("t1234567890123");
    await button(page, "Save").click();

    await expect(page).toHaveURL(/\/settings\?saved=updated/);
    await expect(page.getByRole("status").filter({ hasText: "Store details saved" })).toBeVisible();
    await expect(field(page, /Phone/)).toHaveValue("0436239999");
    expect(await stored()).toMatchObject({ phone: "0436239999", t_number: "T1234567890123" });

    await page.goto("/audit");
    await expect(page.getByText("Edited store details").first()).toBeVisible();
  });

  test("a wrong T-number is refused and the typed value stays; an empty one is allowed", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/settings");
    await field(page, /\(T-number\)/).fill("T123");
    await button(page, "Save").click();
    await expectMessage(page, "Invalid registration number: T followed by 13 digits, e.g. T1234567890123");
    await expect(field(page, /\(T-number\)/)).toHaveValue("T123");
    expect((await stored()).t_number).toBe("T9040001055774");

    await field(page, /\(T-number\)/).fill("");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await stored()).t_number).toBeNull();
  });

  test("a required field cannot be emptied", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/settings");
    await field(page, /Company name, Japanese/).fill("");
    await button(page, "Save").click();
    await expectMessage(page, "This field is required");
    expect((await stored()).company_name_ja).toBe("株式会社 プラトーン・アジアンフード");
  });

  for (const role of ["admin", "staff"] as const) {
    test(`${role}: no menu entry and the page says no access`, async ({ page }) => {
      await loginAs(page, role);
      await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Store Details/ })).toHaveCount(0);
      await page.goto("/settings");
      await expect(page.getByText("You don't have access to this page")).toBeVisible();
      await expect(page.getByLabel(/Company name/)).toHaveCount(0);
    });
  }

  test("not signed in: sent to the login page", async ({ page }) => {
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/login/);
  });
});
