import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { addGroup, addPack, addProduct, button, link, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const priceOf = async (sku: string) =>
  (await sql<{ standard_price: number; rate: number }>(
    "select p.standard_price, t.rate_percentage::float rate from products p join tax_rates t on t.id = p.tax_rate_id where p.sku = $1",
    [sku],
  ))[0];

async function openPrices(page: Page) {
  await page.goto("/products");
  await link(page, "Prices & tax").click();
  await expect(page.locator("#price-file")).toBeVisible();
}

const summary = (page: Page) => page.getByRole("status").filter({ hasText: /rows/ });

async function exportXlsx(page: Page) {
  const [download] = await Promise.all([page.waitForEvent("download"), link(page, "Export \\.xlsx").click()]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile((await download.path())!);
  return { book, sheet: book.worksheets[0], name: download.suggestedFilename() };
}

const choose = async (page: Page, book: ExcelJS.Workbook, name = "prices.xlsx") =>
  page.locator("#price-file").setInputFiles({ name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await book.xlsx.writeBuffer()) });

test.describe("updating prices and tax from a file", () => {
  test("export, change the tax rate and a price in Excel, preview, confirm", async ({ page }) => {
    const rice = await addProduct({ sku: "A-1", price: 1080, cost: 800, taxPercentage: 8, stock: 9 });
    await addProduct({ sku: "B-2", price: 200, cost: 100, taxPercentage: 8 });
    await addProduct({ sku: "OLD", active: false });
    await addPack({ productId: rice, contents: 10, price: 9000 });
    await addGroup("Wholesale");
    await loginAs(page, "admin");
    await openPrices(page);

    const { book, sheet, name } = await exportXlsx(page);
    expect(name).toMatch(/^prices-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const header = (sheet.getRow(1).values as string[]).slice(1).map(String);
    expect(header.some((cell) => cell.includes("(Group price: Wholesale)"))).toBe(true);
    // Active products only, in SKU order, with no stock column.
    expect([sheet.getRow(2).getCell(1).value, sheet.getRow(3).getCell(1).value, sheet.getRow(4).getCell(1).value]).toEqual(["A-1", "B-2", null]);
    expect(header.join("|")).not.toMatch(/stock|Stock/);

    // The tax rate goes from 8 to 10 and A-1's price changes; B-2 is left as it is.
    sheet.getRow(2).getCell(4).value = 10;
    sheet.getRow(2).getCell(5).value = 1100;
    await choose(page, book);
    await button(page, "Check file").click();

    await expect(summary(page)).toContainText("2 rows · 1 will change · 1 unchanged · 0 with problems");
    await expect(page.getByRole("row", { name: /A-1/ })).toContainText("8% → 10%");
    await expect(page.getByRole("row", { name: /A-1/ })).toContainText("¥1,080 → ¥1,100");
    await expect(page.getByRole("row", { name: /B-2/ })).toContainText("Same prices as now");
    // The preview saved nothing.
    expect(await priceOf("A-1")).toEqual({ standard_price: 1080, rate: 8 });

    await button(page, "Confirm update").click();
    await expect(page.getByRole("status").filter({ hasText: "Updated 1 products, skipped 1" })).toBeVisible();
    expect(await priceOf("A-1")).toEqual({ standard_price: 1100, rate: 10 });
    expect(await priceOf("B-2")).toEqual({ standard_price: 200, rate: 8 });
    expect(await sql("select 1 from audit_logs where action = 'product.price_import'")).toHaveLength(1);
  });

  test("a wrong row blocks the whole file; fixing it lets the same screen succeed", async ({ page }) => {
    await addProduct({ sku: "A-1", price: 100 });
    await addProduct({ sku: "B-2", price: 200 });
    await loginAs(page, "admin");
    await openPrices(page);

    const { book, sheet } = await exportXlsx(page);
    sheet.getRow(2).getCell(5).value = 150;
    sheet.getRow(3).getCell(5).value = 0;
    await choose(page, book, "bad.xlsx");
    await button(page, "Check file").click();

    await expect(summary(page)).toContainText("1 with problems");
    await expect(page.getByRole("row", { name: /B-2/ })).toBeVisible();
    await expect(button(page, "Confirm update")).toHaveCount(0);
    expect((await priceOf("A-1")).standard_price).toBe(100);

    sheet.getRow(3).getCell(5).value = 250;
    await choose(page, book, "fixed.xlsx");
    await button(page, "Check file").click();
    await expect(summary(page)).toContainText("2 will change");
    await button(page, "Confirm update").click();
    await expect(page.getByRole("status").filter({ hasText: "Updated 2 products" })).toBeVisible();
    expect([(await priceOf("A-1")).standard_price, (await priceOf("B-2")).standard_price]).toEqual([150, 250]);
  });

  test("a CSV with only some columns works, and a file with nothing to change says so", async ({ page }) => {
    await addProduct({ sku: "A-1", price: 100 });
    await loginAs(page, "admin");
    await openPrices(page);

    await page.locator("#price-file").setInputFiles({ name: "p.csv", mimeType: "text/csv", buffer: Buffer.from("SKU,Name TH\nA-1,x\n") });
    await button(page, "Check file").click();
    await expect(page.getByRole("status").filter({ hasText: "no price or tax column" })).toBeVisible();

    await page.locator("#price-file").setInputFiles({ name: "p.csv", mimeType: "text/csv", buffer: Buffer.from("SKU,Price\nA-1,120\n") });
    await button(page, "Check file").click();
    await expect(summary(page)).toContainText("1 will change");
    await button(page, "Confirm update").click();
    await expect(page.getByRole("status").filter({ hasText: "Updated 1 products" })).toBeVisible();
    expect((await priceOf("A-1")).standard_price).toBe(120);
  });

  test("staff can neither open the page nor download the file", async ({ page }) => {
    await addProduct({ sku: "A-1" });
    await loginAs(page, "staff");
    await page.goto("/products/prices");
    await expect(page.locator("#price-file")).toHaveCount(0);
    expect((await page.request.get("/api/products/prices/export")).status()).toBe(403);
  });
});
