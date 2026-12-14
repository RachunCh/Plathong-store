import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const search = (page: Page) => page.getByRole("combobox", { name: /Search or scan a product/ });
const row = (page: Page, sku: string) => page.locator(`[data-testid=receive-table] tr[data-sku="${sku}"]`);
const quantity = (page: Page, sku: string) => page.getByLabel(new RegExp(`Quantity received\\) ${sku}$`));
const stockOf = async (sku: string) => (await sql<{ s: number }>("select stock_quantity::float s from products where sku = $1", [sku]))[0].s;

async function pick(page: Page, query: string, name: RegExp) {
  await search(page).fill(query);
  await page.getByRole("listbox").getByRole("option", { name }).click();
}

test.describe("receiving stock for many products", () => {
  test("search products, type the quantities, save: each is added to its stock and the history", async ({ page }) => {
    await addProduct({ sku: "MILK", nameTh: "นมสด", nameJa: "牛乳", stock: 10 });
    await addProduct({ sku: "TEA", nameTh: "ชาเขียว", nameJa: "緑茶", stock: 0 });
    await addProduct({ sku: "VEG", nameTh: "ผักกาด", nameJa: "白菜", stock: 1.5, soldByWeight: true });
    await loginAs(page, "admin");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Receive Stock\)/ }).click();
    await expect(page).toHaveURL(/\/stock\/receive/);
    await expect(page.getByTestId("receive-blockers")).toContainText("No product chosen");
    await expect(button(page, "Save")).toBeDisabled();

    await pick(page, "MILK", /MILK/);
    await expect(row(page, "MILK")).toContainText("10"); // the current stock is shown
    await expect(quantity(page, "MILK")).toBeFocused();
    await page.keyboard.type("5");
    await expect(row(page, "MILK").getByTestId("stock-after")).toHaveText("15");
    await page.keyboard.press("Enter"); // back to the search box for the next product
    await expect(search(page)).toBeFocused();

    await pick(page, "TEA", /TEA/);
    await page.keyboard.type("24");
    await pick(page, "VEG", /VEG/);
    await page.keyboard.type("2.25");
    await expect(row(page, "VEG").getByTestId("stock-after")).toHaveText("3.75 kg");
    await expect(page.getByTestId("receive-count")).toContainText("3 / 500");
    await page.getByLabel(/Note, optional/).fill("Delivery from supplier");
    await button(page, "Save").click();

    const done = page.getByTestId("receive-done");
    await expect(done).toContainText("Stock received");
    await expect(done).toContainText("+24");
    expect(await stockOf("MILK")).toBe(15);
    expect(await stockOf("TEA")).toBe(24);
    expect(await stockOf("VEG")).toBe(3.75);
    expect(await sql("select reason, note, count(*)::int n from stock_movements group by 1, 2")).toEqual([{ reason: "stock_in", note: "Delivery from supplier", n: 3 }]);
    expect(await sql("select 1 from audit_logs where action = 'inventory.receive'")).toHaveLength(1);

    // Receive more starts a fresh list.
    await button(page, "Receive more").click();
    await expect(page.getByTestId("receive-count")).toContainText("0 / 500");
  });

  test("opening Receive Stock again after a save (from the menu) shows an empty list, not the old summary", async ({ page }) => {
    await addProduct({ sku: "MILK", stock: 4 });
    await loginAs(page, "admin");
    const menu = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Receive Stock\)/ });
    await menu.click();
    await pick(page, "MILK", /MILK/);
    await page.keyboard.type("5");
    await button(page, "Save").click();
    await expect(page.getByTestId("receive-done")).toBeVisible();

    // The same menu entry while on the page, then leaving and coming back.
    await menu.click();
    await expect(page.getByTestId("receive-done")).toHaveCount(0);
    await expect(page.getByTestId("receive-count")).toContainText("0 / 500");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Products\)/ }).first().click();
    await expect(page).toHaveURL(/\/products/);
    await menu.click();
    await expect(page.getByTestId("receive-done")).toHaveCount(0);
    await expect(page.getByTestId("receive-count")).toContainText("0 / 500");
    expect(await stockOf("MILK")).toBe(9);
  });

  test("a product already in the list is not added twice; a scanned code adds it; a wrong quantity blocks Save", async ({ page }) => {
    await addProduct({ sku: "MILK", barcode: "4901111111111", stock: 4 });
    await loginAs(page, "admin");
    await page.goto("/stock/receive");
    await search(page).fill("4901111111111");
    await search(page).press("Enter");
    await expect(row(page, "MILK")).toHaveCount(1);
    await search(page).fill("MILK");
    await search(page).press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "already in the list" })).toBeVisible();
    await expect(row(page, "MILK")).toHaveCount(1);

    await expect(button(page, "Save")).toBeDisabled(); // no quantity yet
    for (const bad of ["0", "abc", "-2", "1.5"]) {
      await quantity(page, "MILK").fill(bad);
      await expect(button(page, "Save"), bad).toBeDisabled();
    }
    await expect(row(page, "MILK")).toContainText("Whole number only"); // the last one: 1.5
    await quantity(page, "MILK").fill("6");
    await expect(button(page, "Save")).toBeEnabled();
    await row(page, "MILK").getByRole("button", { name: /Remove/ }).click();
    await expect(row(page, "MILK")).toHaveCount(0);
    await expect(button(page, "Save")).toBeDisabled();
    expect(await stockOf("MILK")).toBe(4);
  });

  test("Cancel leaves without saving (asking first when the list has products)", async ({ page }) => {
    await addProduct({ sku: "MILK", stock: 4 });
    await loginAs(page, "admin");
    await page.goto("/stock/receive");
    await pick(page, "MILK", /MILK/);
    await page.keyboard.type("5");

    page.once("dialog", (dialog) => dialog.dismiss()); // "no": stay
    await page.getByRole("link", { name: /\(Cancel\)/ }).click();
    await expect(page).toHaveURL(/\/stock\/receive/);
    expect(await quantity(page, "MILK").inputValue()).toBe("5");

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("link", { name: /\(Cancel\)/ }).click();
    await expect(page).toHaveURL(/\/products/);
    expect(await stockOf("MILK")).toBe(4);
  });

  test("Staff have no Receive Stock menu entry and the page says no access", async ({ page }) => {
    await loginAs(page, "staff");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Receive Stock\)/ })).toHaveCount(0);
    await page.goto("/stock/receive");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
  });

  test("it works on a phone @mobile", async ({ page }) => {
    await addProduct({ sku: "MILK", stock: 4 });
    await loginAs(page, "admin");
    await page.goto("/stock/receive");
    await pick(page, "MILK", /MILK/);
    await page.keyboard.type("5");
    await button(page, "Save").click();
    await expect(page.getByTestId("receive-done")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
