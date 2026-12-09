import { expect, test, type Page } from "@playwright/test";
import { addCustomer, addGroup, button, expectMessage, link, loginAs, reset, settle, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const customerRows = () =>
  sql<{ name: string; phone: string | null; note: string | null; is_active: boolean; group_name: string }>(
    `select c.name, c.phone, c.note, c.is_active, g.name group_name from customers c
     join customer_groups g on g.id = c.customer_group_id order by c.name`,
  );

async function fill(page: Page, values: { name?: string; phone?: string; note?: string; postalCode?: string; address?: string }) {
  for (const [field, value] of Object.entries(values)) {
    await page.locator(`input[name="${field}"]`).fill(value);
  }
}

const toggle = (page: Page) => page.getByRole("switch");

test.describe("adding and editing customers", () => {
  test("adds a customer; the phone is stored without spaces, hyphens or full-width digits", async ({ page }) => {
    const group = await addGroup("Retail");
    await loginAs(page, "admin");
    await page.goto("/customers/new");
    await fill(page, { name: "  สมชาย  ", phone: "０９０ - 1234-5678", note: "likes ramen" });
    await button(page, "Add customer").click();

    await expect(page).toHaveURL(/\/customers\?saved=created/);
    expect(await customerRows()).toEqual([
      { name: "สมชาย", phone: "09012345678", note: "likes ramen", is_active: true, group_name: "Retail" },
    ]);
    expect(group).toBeTruthy();
  });

  test("shows a message under the field, and keeps what was typed", async ({ page }) => {
    await addGroup("Retail");
    await loginAs(page, "admin");
    await page.goto("/customers/new");

    await button(page, "Add customer").click();
    await settle(page);
    await expectMessage(page, "This field is required");

    await fill(page, { name: "Taro", phone: "12ab" });
    await button(page, "Add customer").click();
    await settle(page);
    await expectMessage(page, "Invalid phone number (8-15 digits; spaces and hyphens are fine)");
    await expect(page.locator('input[name="name"]')).toHaveValue("Taro");
    expect(await customerRows()).toEqual([]);
  });

  test("the same phone number can't be used twice, however it is written", async ({ page }) => {
    const group = await addGroup("Retail");
    await addCustomer({ name: "Hanako", groupId: group, phone: "0901234567" });
    await loginAs(page, "admin");
    await page.goto("/customers/new");
    await fill(page, { name: "Jiro", phone: "090-123-4567" });
    await button(page, "Add customer").click();
    await settle(page);
    await expectMessage(page, "A customer with this phone number already exists");
    expect(await customerRows()).toHaveLength(1);
  });

  test("a phone number is optional, and several customers can have none", async ({ page }) => {
    await addGroup("Retail");
    await loginAs(page, "admin");
    for (const name of ["One", "Two"]) {
      await page.goto("/customers/new");
      await fill(page, { name });
      await button(page, "Add customer").click();
      await expect(page).toHaveURL(/saved=created/);
    }
    expect((await customerRows()).map((row) => row.phone)).toEqual([null, null]);
  });

  test("editing changes the group and the change is audited", async ({ page }) => {
    const retail = await addGroup("Retail");
    await addGroup("Wholesale");
    const id = await addCustomer({ name: "Hanako", groupId: retail });
    await loginAs(page, "admin");
    await page.goto(`/customers/${id}`);
    await page.locator('select[name="customerGroupId"]').selectOption({ label: "Wholesale" });
    await button(page, "Save").click();

    await expect(page).toHaveURL(/saved=updated/);
    expect((await customerRows())[0].group_name).toBe("Wholesale");
    const audit = await sql<{ action: string }>("select action from audit_logs where action like 'customer.%' order by created_at");
    expect(audit.map((row) => row.action)).toContain("customer.group_change");
  });

  test("the edit page always shows what is saved now, not an older copy", async ({ page }) => {
    const group = await addGroup("Retail");
    const id = await addCustomer({ name: "Before", groupId: group });
    await loginAs(page, "admin");
    await page.goto(`/customers/${id}`);
    await expect(page.locator('input[name="name"]')).toHaveValue("Before");
    await sql("update customers set name = 'After' where id = $1", [id]);
    await page.goto("/customers");
    await page.goto(`/customers/${id}`);
    await expect(page.locator('input[name="name"]')).toHaveValue("After");
  });

  // Regression: the on/off switch used to fall back to its old value after a failed save.
  test("the active switch keeps its position after failed saves, and saves what is shown", async ({ page }) => {
    const group = await addGroup("Retail");
    const other = await addCustomer({ name: "Other", groupId: group, phone: "0901234567" });
    const id = await addCustomer({ name: "Target", groupId: group });
    await loginAs(page, "admin");
    await page.goto(`/customers/${id}`);

    await expect(toggle(page)).toHaveAttribute("aria-checked", "true");
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");

    for (let attempt = 0; attempt < 2; attempt++) {
      await fill(page, { phone: "090 123 4567" }); // taken by someone else: fails
      await button(page, "Save").click();
      await settle(page);
      await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
    }

    await fill(page, { phone: "" });
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await customerRows()).find((row) => row.name === "Target")?.is_active).toBe(false);
    expect((await customerRows()).find((row) => row.name === "Other")?.is_active).toBe(true);
    expect(other).toBeTruthy();
  });

  test("a deactivated customer can be activated again", async ({ page }) => {
    const group = await addGroup("Retail");
    const id = await addCustomer({ name: "Sleeping", groupId: group, active: false });
    await loginAs(page, "admin");
    await page.goto(`/customers/${id}`);
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
    await toggle(page).click();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await customerRows())[0].is_active).toBe(true);
  });
});

test.describe("delivery address", () => {
  test("is optional; a postal code is tidied to 123-4567; the address is kept as typed", async ({ page }) => {
    await addGroup("Retail");
    await loginAs(page, "admin");
    await page.goto("/customers/new");
    await fill(page, { name: "Taro", postalCode: "２９０００５１", address: "千葉県市原市君塚2-13-11 パールグレイ1階" });
    await button(page, "Add customer").click();
    await expect(page).toHaveURL(/saved=created/);
    expect((await sql<{ postal_code: string; address: string }>("select postal_code, address from customers"))[0]).toEqual({
      postal_code: "290-0051", address: "千葉県市原市君塚2-13-11 パールグレイ1階",
    });

    await page.goto("/customers/new");
    await fill(page, { name: "Plain" });
    await button(page, "Add customer").click();
    await expect(page).toHaveURL(/saved=created/);
    expect((await sql<{ postal_code: string | null }>("select postal_code from customers where name = 'Plain'"))[0].postal_code).toBeNull();
  });

  test("a wrong postal code is refused with a message and what was typed is kept", async ({ page }) => {
    await addGroup("Retail");
    await loginAs(page, "admin");
    await page.goto("/customers/new");
    await fill(page, { name: "Taro", postalCode: "123", address: "x" });
    await button(page, "Add customer").click();
    await expectMessage(page, "Invalid postal code (7 digits, e.g. 290-0051)");
    await expect(page.locator('input[name="address"]:visible')).toHaveValue("x");
    expect(await customerRows()).toEqual([]);
  });

  test("can be changed and cleared when editing", async ({ page }) => {
    const group = await addGroup("Retail");
    const id = await addCustomer({ name: "Hanako", groupId: group });
    await sql("update customers set postal_code = '100-0001', address = 'Old' where id = $1", [id]);
    await loginAs(page, "admin");
    await page.goto(`/customers/${id}`);
    await expect(page.locator('input[name="postalCode"]:visible')).toHaveValue("100-0001");
    await fill(page, { postalCode: "", address: "" });
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await sql<{ postal_code: string | null; address: string | null }>("select postal_code, address from customers"))[0]).toEqual({ postal_code: null, address: null });
  });
});

test.describe("finding customers", () => {
  test("search by name or phone (ignoring spaces and hyphens), group and status filters", async ({ page }) => {
    const retail = await addGroup("Retail");
    const wholesale = await addGroup("Wholesale");
    await addCustomer({ name: "Hanako Sato", groupId: retail, phone: "09011112222" });
    await addCustomer({ name: "Taro Suzuki", groupId: wholesale, phone: "08033334444" });
    await addCustomer({ name: "Old Customer", groupId: retail, active: false });
    await loginAs(page, "admin");

    await page.goto("/customers?q=hanako");
    await expect(page.getByRole("row", { name: /Hanako Sato/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Taro/ })).toHaveCount(0);

    await page.goto("/customers?q=080-3333");
    await expect(page.getByRole("row", { name: /Taro Suzuki/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Hanako/ })).toHaveCount(0);

    await page.goto(`/customers?group=${wholesale}`);
    await expect(page.getByRole("row", { name: /Taro Suzuki/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Hanako/ })).toHaveCount(0);

    await page.goto("/customers?status=inactive");
    await expect(page.getByRole("row", { name: /Old Customer/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Hanako/ })).toHaveCount(0);

    await page.goto("/customers?q=zzzz");
    await expect(page.getByText("(No customers found)").or(page.getByText(/ไม่พบ|見つかりません/))).toBeVisible();
  });

  test("odd search and page values in the address don't break the page", async ({ page }) => {
    await addGroup("Retail");
    await loginAs(page, "admin");
    for (const query of ["?q=%25", "?q=%27%3B--", "?group=nope&status=weird&page=-4", "?page=99999999999999"]) {
      await page.goto(`/customers${query}`);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await expect(page.getByText(/Application error|Internal Server Error/)).toHaveCount(0);
    }
  });

  test("typing in the search box suggests customers and choosing one opens them", async ({ page }) => {
    const group = await addGroup("Retail");
    await addCustomer({ name: "Hanako Sato", groupId: group, phone: "09011112222" });
    await loginAs(page, "admin");
    await page.goto("/customers");
    await page.locator("input[role=combobox]").fill("hana");
    await page.getByRole("listbox").getByRole("option", { name: /Hanako Sato/ }).click();
    await expect(page.getByRole("row", { name: /Hanako Sato/ })).toBeVisible();
  });
});

test.describe("permissions", () => {
  test("Staff can edit customers but not add them; Admin can add", async ({ page }) => {
    const group = await addGroup("Retail");
    const id = await addCustomer({ name: "Existing", groupId: group });
    await loginAs(page, "staff");
    await page.goto("/customers");
    await expect(page.getByRole("link", { name: /\(Edit\)/ })).toBeVisible();
    await expect(link(page, "Add customer")).toHaveCount(0);
    await page.goto("/customers/new");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.locator('input[name="name"]:visible')).toHaveCount(0);
    expect(await customerRows()).toHaveLength(1);

    await page.goto(`/customers/${id}`);
    await fill(page, { name: "Renamed by staff", address: "千葉県市原市" });
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await customerRows())[0]).toMatchObject({ name: "Renamed by staff" });

    await page.context().clearCookies();
    await loginAs(page, "admin");
    await page.goto("/customers");
    await expect(link(page, "Add customer")).toBeVisible();
    await page.goto("/customers/new");
    await fill(page, { name: "Added by admin" });
    await button(page, "Add customer").click();
    await expect(page).toHaveURL(/saved=created/);
    expect(await customerRows()).toHaveLength(2);
  });

  test("an unknown or malformed customer id is a not-found page", async ({ page }) => {
    await loginAs(page, "admin");
    for (const id of ["nope", "00000000-0000-4000-8000-000000000000"]) {
      await page.goto(`/customers/${id}`);
      await expect(page.getByText(/could not be found/i)).toBeVisible();
    }
  });
});
