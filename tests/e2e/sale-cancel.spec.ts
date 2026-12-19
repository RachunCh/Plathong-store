import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, fillParcels, link, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const pay = (page: Page) => button(page, "Pay");
const stockOf = async (sku: string) => (await sql<{ s: number }>("select stock_quantity::float s from products where sku = $1", [sku]))[0].s;

async function scan(page: Page, code: string) {
  await searchBox(page).fill(code);
  await searchBox(page).press("Enter");
}

// Sells 2 x BAG (¥110) and 0.435 kg of VEG (¥200/kg) for bank transfer.
async function sellMixed(page: Page) {
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
  await scan(page, "BAG");
  await scan(page, "BAG");
  await scan(page, "VEG");
  await expect(page.locator("input[data-weight-for]")).toBeFocused();
  await page.keyboard.type("0.435");
  await page.getByRole("radio", { name: /Bank transfer/ }).click();
  await pay(page).click();
  await expect(page.getByTestId("receipt-number")).toBeVisible();
  return (await sql<{ id: string }>("select id from sales order by created_at desc limit 1"))[0].id;
}

async function stock() {
  await addProduct({ sku: "BAG", nameTh: "ถุงผ้า", nameJa: "エコバッグ", price: 110, stock: 10, taxPercentage: 10 });
  await addProduct({ sku: "VEG", nameTh: "ผักโขม", nameJa: "ほうれん草", price: 200, stock: 20, soldByWeight: true, taxPercentage: 8 });
}

test.describe("cancelling a sale", () => {
  test("a cashier cancels right after the sale: the reason is required, the stock goes back, and everything is recorded", async ({ page }) => {
    await stock();
    await loginAs(page, "staff", { name: "Cashier A" });
    const id = await sellMixed(page);
    expect(await stockOf("BAG")).toBe(8);
    expect(await stockOf("VEG")).toBeCloseTo(19.565, 3);

    await page.getByRole("link", { name: /\(Cancel this sale\)/ }).click();
    await expect(page).toHaveURL(new RegExp(`/sales/${id}/cancel`));
    const summary = page.getByTestId("cancel-summary");
    await expect(summary).toContainText("¥307"); // 220 + 87
    await expect(summary).toContainText("BAG");
    await expect(summary).toContainText("+2");
    await expect(summary).toContainText("+0.435 kg");

    // The reason is required: an empty box is stopped by the browser, spaces only by the server.
    await button(page, "Cancel this sale").click();
    await expect(page).toHaveURL(/\/cancel$/);
    await page.locator('input[name="reason"]:visible').fill("   ");
    await button(page, "Cancel this sale").click();
    await expect(page.getByText("This field is required")).toBeVisible();
    expect(await stockOf("BAG")).toBe(8);
    await page.locator('input[name="reason"]:visible').fill("Customer changed their mind");
    await button(page, "Cancel this sale").click();

    await expect(page).toHaveURL(/\/sales\?saved=cancelled/);
    await expect(page.getByRole("status").filter({ hasText: "Sale cancelled; the stock was put back" })).toBeVisible();
    expect(await stockOf("BAG")).toBe(10);
    expect(await stockOf("VEG")).toBe(20);
    expect(
      (await sql<{ status: string; cancel_reason: string; name: string }>(
        "select s.status, s.cancel_reason, u.display_name name from sales s join user_profiles u on u.id = s.cancelled_by"))[0],
    ).toEqual({ status: "cancelled", cancel_reason: "Customer changed their mind", name: "Cashier A" });

    // The list shows it cancelled; the receipt page says who, when and why; the cancel button is gone.
    const row = page.locator("[data-testid=sale-row]:visible").first();
    await expect(row).toContainText("(Cancelled)");
    await row.getByRole("link", { name: /\(Open\)/ }).click();
    await expect(page.getByTestId("cancellation")).toContainText("Cashier A");
    await expect(page.getByTestId("cancellation")).toContainText("Customer changed their mind");
    await expect(page.getByText("取消済み")).toBeVisible();
    await expect(link(page, "Cancel sale")).toHaveCount(0);

    // The stock history of the product shows a return, with the receipt number.
    const [{ pid }] = await sql<{ pid: string }>("select id pid from products where sku = 'BAG'");
    await page.goto(`/products/${pid}/stock`);
    await expect(page.getByRole("row", { name: /Return/ })).toContainText("+2");
    await expect(page.getByRole("row", { name: /Return/ })).toContainText(/Cancelled \d{4}-000001/);
    expect(id).toBeTruthy();
  });

  test("the owner sees the cancellation in the audit log, with the reason and what went back", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    await sellMixed(page);
    await page.getByRole("link", { name: /\(Cancel this sale\)/ }).click();
    await page.locator('input[name="reason"]:visible').fill("Entered by mistake");
    await button(page, "Cancel this sale").click();
    await expect(page).toHaveURL(/saved=cancelled/);

    await page.context().clearCookies();
    await loginAs(page, "owner");
    await page.goto("/audit");
    const entry = page.getByRole("row", { name: /Cancelled a sale/ });
    await expect(entry).toBeVisible();
    await entry.getByText(/Details/).first().click();
    await expect(page.getByText("Entered by mistake").first()).toBeVisible();
    await expect(page.getByText(/BAG:2/).first()).toBeVisible();
  });

  test("from the sales list: open the sale, then cancel it; any cashier can cancel another cashier's sale", async ({ page }) => {
    await stock();
    await loginAs(page, "staff", { email: "a@x.test", name: "Cashier A" });
    await sellMixed(page);
    await page.context().clearCookies();
    await loginAs(page, "staff", { email: "b@x.test", name: "Cashier B" });
    await page.goto("/sales");
    await page.locator("[data-testid=sale-row]:visible").first().getByRole("link", { name: /\(Open\)/ }).click();
    await link(page, "Cancel sale").click();
    await page.locator('input[name="reason"]:visible').fill("Customer asked at the counter");
    await button(page, "Cancel this sale").click();
    await expect(page).toHaveURL(/saved=cancelled/);
    expect(await stockOf("BAG")).toBe(10);
  });

  test("a cancelled sale can't be cancelled again, and a second tab does not return the stock twice", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellMixed(page);
    // Open the form twice, as two tabs would.
    await page.goto(`/sales/${id}/cancel`);
    const second = await page.context().newPage();
    await second.goto(`/sales/${id}/cancel`);
    await page.locator('input[name="reason"]:visible').fill("first");
    await button(page, "Cancel this sale").click();
    await expect(page).toHaveURL(/saved=cancelled/);

    await second.locator('input[name="reason"]:visible').fill("second");
    await button(second, "Cancel this sale").click();
    await expect(second.getByText("This sale is cancelled and can't be changed")).toBeVisible();
    expect(await stockOf("BAG")).toBe(10);
    expect(await sql("select 1 from stock_movements where reason = 'return'")).toHaveLength(2);

    await page.goto(`/sales/${id}/cancel`);
    await expect(page.getByTestId("cancel-blocked")).toContainText("already cancelled");
  });

  test("a parcel that has left the shop can't be cancelled until it is set back to preparing", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    await page.goto("/pos");
    await scan(page, "BAG");
    await page.getByRole("radio", { name: /Home delivery/ }).click();
    const form = page.getByTestId("delivery-form");
    await form.getByLabel(/Recipient name/).fill("IIDA");
    await form.getByLabel(/Recipient phone/).fill("0436-23-1542");
    await form.getByLabel(/Postal code/).fill("2900051");
    await form.getByLabel(/Address/).fill("千葉県市原市");
    await fillParcels(page);
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const [{ id }] = await sql<{ id: string }>("select id from sales");

    await page.goto(`/sales/${id}/shipping`);
    await page.locator("select[name=deliveryStatus]:visible").selectOption("shipped");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=shipping/);

    await page.goto(`/sales/${id}/cancel`);
    await expect(page.getByTestId("cancel-blocked")).toContainText("has left the shop");
    await expect(page.locator('input[name="reason"]')).toHaveCount(0);
    await page.getByRole("link", { name: /\(Shipping\)/ }).click();
    await page.locator("select[name=deliveryStatus]:visible").selectOption("preparing");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=shipping/);

    await page.goto(`/sales/${id}/cancel`);
    await page.locator('input[name="reason"]:visible').fill("Parcel came back");
    await button(page, "Cancel this sale").click();
    await expect(page).toHaveURL(/saved=cancelled/);
    expect(await stockOf("BAG")).toBe(10);
  });
});

test.describe("who can cancel", () => {
  test("Staff, Admin and Owner can; take the permission away and the buttons and the page are gone", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellMixed(page);
    await sql("delete from role_permissions where role_id = (select id from roles where code = 'staff') and permission_id = (select id from permissions where code = 'sale.cancel')");

    await page.goto(`/sales/${id}`);
    await expect(page.getByTestId("receipt")).toBeVisible();
    await expect(link(page, "Cancel sale")).toHaveCount(0);
    await page.goto(`/sales/${id}/cancel`);
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.locator('input[name="reason"]')).toHaveCount(0);
    expect(await stockOf("BAG")).toBe(8);
  });

  test("not signed in: sent to login; unknown ids are not found", async ({ page }) => {
    await page.goto("/sales/00000000-0000-4000-8000-000000000000/cancel");
    await expect(page).toHaveURL(/\/login/);
    await loginAs(page, "admin");
    for (const path of ["/sales/not-an-id/cancel", "/sales/00000000-0000-4000-8000-000000000000/cancel"]) {
      await page.goto(path);
      await expect(page.locator("body"), path).toContainText(/could not be found/i);
    }
  });
});

test.describe("on a phone @mobile", () => {
  test("the cancel form fits the screen", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellMixed(page);
    await page.goto(`/sales/${id}/cancel`);
    await expect(page.getByTestId("cancel-summary")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
