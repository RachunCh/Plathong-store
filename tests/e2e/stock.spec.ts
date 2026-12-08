import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, expectMessage, loginAs, reset, settle, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const stockOf = async (sku: string) =>
  (await sql<{ stock_quantity: number }>("select stock_quantity from products where sku = $1", [sku]))[0].stock_quantity;
const movements = (sku: string) =>
  sql<{ reason: string; quantity_change: number; quantity_after: number; note: string | null }>(
    `select m.reason, m.quantity_change, m.quantity_after, m.note from stock_movements m
     join products p on p.id = m.product_id where p.sku = $1 order by m.created_at, m.id`,
    [sku],
  );

const mode = (page: Page, english: string) =>
  page.getByRole("radio", { name: new RegExp(`\\(${english}\\)`) });

async function submit(page: Page, quantity: string, note?: string) {
  const form = page.locator("form:visible", { has: page.locator('input[name="quantity"]') });
  await form.locator('input[name="quantity"]').fill(quantity);
  if (note !== undefined) await form.locator('input[name="note"]').fill(note);
  await button(page, "Save").click();
  await settle(page);
}

test.describe("recording stock", () => {
  test("stock in adds to the current stock and is written to the history", async ({ page }) => {
    const id = await addProduct({ sku: "A-1", stock: 5 });
    await loginAs(page, "admin");
    await page.goto(`/products/${id}/stock`);
    await submit(page, "7", "weekly delivery");

    expect(await stockOf("A-1")).toBe(12);
    expect(await movements("A-1")).toEqual([
      { reason: "stock_in", quantity_change: 7, quantity_after: 12, note: "weekly delivery" },
    ]);
    await expect(page.getByRole("row", { name: /weekly delivery/ })).toBeVisible();
    await expectMessage(page, "Stock movement recorded");
  });

  test("adjust sets the stock to the counted number (down and up) and needs a reason", async ({ page }) => {
    const id = await addProduct({ sku: "A-2", stock: 10 });
    await loginAs(page, "admin");
    await page.goto(`/products/${id}/stock`);
    await mode(page, "Adjust").click();

    await submit(page, "4", "");
    await expectMessage(page, "Enter a reason for the adjustment");
    expect(await stockOf("A-2")).toBe(10);

    await submit(page, "4", "counted on the shelf");
    expect(await stockOf("A-2")).toBe(4);

    await submit(page, "9", "found more in the back");
    expect(await stockOf("A-2")).toBe(9);
    expect((await movements("A-2")).map((m) => [m.reason, m.quantity_change, m.quantity_after])).toEqual([
      ["adjustment", -6, 4],
      ["adjustment", 5, 9],
    ]);
  });

  // Regression: a failed save used to reset the form to "Stock in", so entering 4
  // after a failed adjust ADDED 4 instead of setting the stock to 4.
  test("after a failed adjust, the next save is still an adjust, not a stock in", async ({ page }) => {
    const id = await addProduct({ sku: "A-3", stock: 10 });
    await loginAs(page, "admin");
    await page.goto(`/products/${id}/stock`);
    await mode(page, "Adjust").click();

    await submit(page, "4", ""); // no reason: fails
    await expect(mode(page, "Adjust")).toHaveAttribute("aria-checked", "true");
    await submit(page, "4", "recount");

    expect(await stockOf("A-3")).toBe(4);
    expect((await movements("A-3"))[0].reason).toBe("adjustment");
  });

  test("the chosen type stays selected after a successful save too", async ({ page }) => {
    const id = await addProduct({ sku: "A-4", stock: 10 });
    await loginAs(page, "admin");
    await page.goto(`/products/${id}/stock`);
    await mode(page, "Adjust").click();
    await submit(page, "3", "first count");
    await submit(page, "6", "second count");

    expect(await stockOf("A-4")).toBe(6);
    expect((await movements("A-4")).map((m) => m.reason)).toEqual(["adjustment", "adjustment"]);
  });

  test("rejects zero, negative and non-numeric stock in; adjusting to the same number does nothing", async ({ page }) => {
    const id = await addProduct({ sku: "A-5", stock: 10 });
    await loginAs(page, "admin");
    await page.goto(`/products/${id}/stock`);

    for (const bad of ["0", "-3", "abc", "", "1.2345"]) {
      await submit(page, bad);
      await expectMessage(page, "Quantity must be a whole number, 1 or more");
    }
    expect(await stockOf("A-5")).toBe(10);

    await mode(page, "Adjust").click();
    await submit(page, "10", "same");
    await expectMessage(page, "The counted quantity equals the current stock, so nothing to adjust");
    expect(await movements("A-5")).toEqual([]);
  });

  test("an adjust to zero is allowed and marks the product as out of stock", async ({ page }) => {
    const id = await addProduct({ sku: "A-6", stock: 3 });
    await loginAs(page, "admin");
    await page.goto(`/products/${id}/stock`);
    await mode(page, "Adjust").click();
    await submit(page, "0", "all spoiled");

    expect(await stockOf("A-6")).toBe(0);
    await expect(page.getByText("(Out)").first()).toBeVisible();
  });
});

test.describe("products sold by weight", () => {
  test("stock in and counting accept decimals; a product sold by piece refuses them", async ({ page }) => {
    const kg = await addProduct({ sku: "KG-1", stock: 2.5, soldByWeight: true });
    const piece = await addProduct({ sku: "PC-1", stock: 5 });
    await loginAs(page, "admin");

    await page.goto(`/products/${kg}/stock`);
    await submit(page, "0.786", "fresh delivery");
    expect(await stockOf("KG-1")).toBe(3.286);
    await expect(page.getByRole("row", { name: /fresh delivery/ })).toContainText("+0.786");
    await mode(page, "Adjust").click();
    await submit(page, "1.25", "weighed again");
    expect(await stockOf("KG-1")).toBe(1.25);
    expect((await movements("KG-1")).map((m) => [m.quantity_change, m.quantity_after])).toEqual([[0.786, 3.286], [-2.036, 1.25]]);

    await page.goto(`/products/${piece}/stock`);
    await submit(page, "1.5");
    await expectMessage(page, "This product isn't sold by weight, so the quantity must be a whole number");
    expect(await stockOf("PC-1")).toBe(5);
  });
});

test.describe("who can record stock", () => {
  test("Staff can see the history but there is no form to change stock", async ({ page }) => {
    const id = await addProduct({ sku: "S-1", stock: 5 });
    await loginAs(page, "staff");
    await page.goto(`/products/${id}/stock`);
    await expect(page.getByText("(Stock history)")).toBeVisible();
    await expect(page.locator('input[name="quantity"]')).toHaveCount(0);
  });

  test("an unknown or malformed product id is a not-found page", async ({ page }) => {
    await loginAs(page, "admin");
    for (const id of ["not-a-uuid", "00000000-0000-4000-8000-000000000000"]) {
      await page.goto(`/products/${id}/stock`);
      await expect(page.getByText(/could not be found/i)).toBeVisible();
    }
  });
});

test.describe("refill alerts", () => {
  test("the dashboard lists products that are out or low, worst first, and the menu shows the count", async ({ page }) => {
    await addProduct({ sku: "R-OUT", nameTh: "หมดแล้ว", stock: 0, threshold: 5 });
    await addProduct({ sku: "R-LOW", nameTh: "เหลือน้อย", stock: 2, threshold: 5 });
    await addProduct({ sku: "R-OK", nameTh: "พอเพียง", stock: 50, threshold: 5 });
    await addProduct({ sku: "R-OFF", nameTh: "ปิดขาย", stock: 0, threshold: 5, active: false });
    await addProduct({ sku: "R-ZERO", nameTh: "ไม่เตือน", stock: 1, threshold: 0 });
    await loginAs(page, "admin");

    const card = page.locator("section", { hasText: "Needs refilling" });
    await expect(card).toContainText("หมดแล้ว");
    await expect(card).toContainText("เหลือน้อย");
    await expect(card).not.toContainText("พอเพียง");
    await expect(card).not.toContainText("ปิดขาย");
    await expect(card).not.toContainText("ไม่เตือน");
    const text = await card.innerText();
    expect(text.indexOf("หมดแล้ว")).toBeLessThan(text.indexOf("เหลือน้อย"));
    await expect(page.getByLabel("2 need attention")).toBeVisible();
  });

  test("it says all is fine when nothing needs refilling, and refilling clears the alert", async ({ page }) => {
    const id = await addProduct({ sku: "R-1", nameTh: "เกือบหมด", stock: 1, threshold: 5 });
    await loginAs(page, "admin");
    await expect(page.getByText("เกือบหมด")).toBeVisible();

    await page.goto(`/products/${id}/stock`);
    await submit(page, "20");
    await page.goto("/dashboard");
    await expect(page.getByText("(Stock levels are fine)")).toBeVisible();
    await expect(page.getByLabel(/need attention/)).toHaveCount(0);
  });

  test("Staff don't see the refill card or the badge", async ({ page }) => {
    await addProduct({ sku: "R-2", stock: 0, threshold: 5 });
    await loginAs(page, "staff");
    await expect(page.getByText("(Needs refilling)")).toHaveCount(0);
    await expect(page.getByLabel(/need attention/)).toHaveCount(0);
  });
});
