import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const scan = async (page: Page, code: string) => {
  await searchBox(page).fill(code);
  await searchBox(page).press("Enter");
};

// An order at the register with a line given free for the reason chosen, and a paid line.
async function giveFree(page: Page, reason: "gift" | "manufacturer" | "other", note: string, free: string[], paid: string[] = []) {
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
  for (const sku of [...free, ...paid]) await scan(page, sku);
  for (const sku of free) await page.getByRole("button", { name: new RegExp(`Free\\) ${sku}$`) }).click();
  await page.getByTestId("free-panel").getByLabel(/Reason/).selectOption(reason);
  await page.getByTestId("free-note-input").fill(note);
  await page.getByRole("radio", { name: /Bank transfer/ }).click();
  await button(page, "Pay").click();
  await expect(page.getByTestId("receipt-number")).toBeVisible();
}

test.describe("the For the Manufacturer report", () => {
  test("the Thai reason reads เพื่อนำไปผลิต, and the report shows the orders, the products and how many of each", async ({ page }) => {
    await addProduct({ sku: "NOOD", nameTh: "บะหมี่", nameJa: "麺", price: 300, stock: 50 });
    await addProduct({ sku: "EGG", nameTh: "ไข่", nameJa: "卵", price: 100, stock: 50 });
    await loginAs(page, "admin");

    await page.goto("/pos");
    await scan(page, "NOOD");
    await page.getByRole("button", { name: /Free\) NOOD$/ }).click();
    await expect(page.getByTestId("free-panel").getByLabel(/Reason/)).toContainText("เพื่อนำไปผลิต (For the manufacturer)");
    await expect(page.getByTestId("free-panel")).not.toContainText("ให้ผู้ผลิต");

    await giveFree(page, "manufacturer", "samples", ["NOOD"], ["EGG"]);
    await giveFree(page, "manufacturer", "second batch", ["NOOD", "EGG"]);
    await giveFree(page, "gift", "for a friend", ["EGG"]); // another reason: not in the report
    expect(await sql("select count(*)::int n from sales where free_reason = 'manufacturer'")).toEqual([{ n: 2 }]);

    await page.getByRole("link", { name: /For the Manufacturer/ }).first().click();
    await expect(page).toHaveURL(/\/reports\/manufacturer/);
    await expect(page.getByTestId("order-count")).toHaveText("2");
    await expect(page.getByTestId("product-count")).toHaveText("2");
    const products = page.locator("[data-testid=manufacturer-products]:visible tr[data-sku]");
    await expect(products).toHaveCount(2);
    await expect(products.filter({ hasText: "NOOD" }).getByTestId("quantity")).toHaveText("2"); // given free in both orders
    await expect(products.filter({ hasText: "EGG" }).getByTestId("quantity")).toHaveText("1"); // only the second; the paid egg and the gift don't count
    const orders = page.locator("[data-testid=manufacturer-orders]:visible tr[data-receipt]");
    await expect(orders).toHaveCount(2);
    await expect(orders.first()).toContainText("second batch");
    await expect(page.getByRole("link", { name: /Download CSV/ }).first()).toHaveAttribute("href", /\/api\/reports\/manufacturer\?from=.*&to=.*/);

    // A period with nothing in it says so.
    await page.goto("/reports/manufacturer?from=2020-01-01&to=2020-01-31");
    await expect(page.getByTestId("empty")).toBeVisible();
    await expect(page.getByTestId("order-count")).toHaveText("0");
  });

  test("Staff can't open it or download its CSV and don't see it in the menu", async ({ page }) => {
    await loginAs(page, "staff");
    await expect(page.getByRole("link", { name: /For the Manufacturer/ })).toHaveCount(0);
    await page.goto("/reports/manufacturer");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
    expect((await page.request.get("/api/reports/manufacturer")).status()).toBe(403);
  });
});
