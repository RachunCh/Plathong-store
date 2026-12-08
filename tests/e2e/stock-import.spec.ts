import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, link, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const stockOf = async (sku: string) =>
  (await sql<{ stock_quantity: number }>("select stock_quantity from products where sku = $1", [sku]))[0].stock_quantity;
const movementCount = async () => (await sql<{ n: number }>("select count(*)::int n from stock_movements"))[0].n;

async function openImport(page: Page) {
  await page.goto("/products/import");
  await expect(page.locator("#stock-file")).toBeVisible();
}

async function choose(page: Page, name: string, content: string | Buffer, mimeType = "text/csv") {
  await page.locator("#stock-file").setInputFiles({
    name,
    mimeType,
    buffer: typeof content === "string" ? Buffer.from(content) : content,
  });
}

const check = async (page: Page) => {
  await button(page, "Check file").click();
};

const summary = (page: Page) => page.getByRole("status").filter({ hasText: /rows/ });

test.describe("importing stock from a file", () => {
  test("a mixed CSV file shows a preview first, and saves only after Confirm", async ({ page }) => {
    await addProduct({ sku: "A-1", nameTh: "สินค้าเอ", stock: 5 });
    await addProduct({ sku: "B-2", stock: 20, barcode: "4901234567894" });
    await addProduct({ sku: "C-3", stock: 7 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(
      page,
      "stock.csv",
      [
        "SKU,Barcode,Type,Quantity,Note",
        "A-1,,in,3,Delivery",
        ",4901234567894,count,12,Recount on the shelf",
        "C-3,,count,7,Same as now",
      ].join("\n"),
    );
    await check(page);

    await expect(summary(page)).toContainText("3 rows · 2 will change · 1 unchanged · 0 with problems");
    await expect(page.getByRole("row", { name: /A-1/ })).toContainText("5 → 8");
    await expect(page.getByRole("row", { name: /B-2/ })).toContainText("20 → 12");
    await expect(page.getByRole("row", { name: /C-3/ })).toContainText("Same as the current stock");
    // The preview saved nothing.
    expect(await stockOf("A-1")).toBe(5);
    expect(await movementCount()).toBe(0);

    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 2 rows, skipped 1" })).toBeVisible();
    expect(await stockOf("A-1")).toBe(8);
    expect(await stockOf("B-2")).toBe(12);
    expect(await stockOf("C-3")).toBe(7);
    expect(await movementCount()).toBe(2);
    expect(await sql("select 1 from audit_logs where action = 'inventory.import'")).toHaveLength(1);

    // It shows in the product's history like any stock change.
    const [{ id }] = await sql<{ id: string }>("select id from products where sku = 'A-1'");
    await page.goto(`/products/${id}/stock`);
    await expect(page.getByRole("row", { name: /Delivery/ })).toContainText("+3");
  });

  test("an Excel file works too", async ({ page }) => {
    await addProduct({ sku: "X-1", stock: 1 });
    await addProduct({ sku: "X-2", stock: 50 });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Stock");
    sheet.addRow(["รหัสสินค้า / 商品コード (SKU)", "ประเภท / 種別 (Type)", "จำนวน / 数量 (Quantity)", "หมายเหตุ / メモ (Note)"]);
    sheet.addRow(["X-1", "in", 9, ""]);
    sheet.addRow(["X-2", "count", 40, "Damaged boxes"]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    await loginAs(page, "admin");
    await openImport(page);
    await choose(page, "stock.xlsx", buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    await check(page);
    await expect(summary(page)).toContainText("2 will change");
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 2 rows" })).toBeVisible();
    expect(await stockOf("X-1")).toBe(10);
    expect(await stockOf("X-2")).toBe(40);
  });

  test("one wrong row blocks everything: there is no Confirm button and nothing is saved", async ({ page }) => {
    await addProduct({ sku: "A-1", stock: 5 });
    await addProduct({ sku: "B-2", stock: 5 });
    await addProduct({ sku: "C-3", stock: 5 });
    await addProduct({ sku: "D-4", stock: 5 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(
      page,
      "bad.csv",
      [
        "SKU,Type,Quantity,Note",
        "A-1,in,3,fine",
        "NOPE,in,3,",
        "B-2,count,4,",
        "A-1,in,1,twice",
        "C-3,sell,1,",
        "D-4,in,0,",
      ].join("\n"),
    );
    await check(page);

    await expect(summary(page)).toContainText("6 rows · 1 will change · 0 unchanged · 5 with problems");
    await expect(page.getByRole("row", { name: /NOPE/ })).toContainText("No product found");
    await expect(page.getByRole("row", { name: /B-2/ })).toContainText("Enter a reason for the adjustment");
    await expect(page.getByRole("row", { name: /^5 A-1.*twice/ })).toContainText("This product appears twice");
    await expect(page.getByRole("row", { name: /C-3/ })).toContainText("Type must be in (stock in) or count");
    await expect(page.getByRole("row", { name: /D-4/ })).toContainText("Quantity must be a whole number, 1 or more");
    await expect(button(page, "Confirm import")).toHaveCount(0);
    expect(await stockOf("A-1")).toBe(5);
    expect(await movementCount()).toBe(0);

    // Only the problem rows can be shown.
    await page.getByLabel(/Show only problems/).check();
    await expect(page.locator("tbody tr:visible[data-status=ok]")).toHaveCount(0);
    await expect(page.locator("tbody tr:visible[data-status=error]")).toHaveCount(5);
  });

  test("choosing another file clears the old preview", async ({ page }) => {
    await addProduct({ sku: "A-1", stock: 5 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(page, "one.csv", "SKU,Type,Quantity\nA-1,in,1");
    await check(page);
    await expect(button(page, "Confirm import")).toBeVisible();
    await choose(page, "two.csv", "SKU,Type,Quantity\nA-1,in,2");
    await expect(button(page, "Confirm import")).toHaveCount(0);
    await expect(summary(page)).toHaveCount(0);
  });

  test("a file with the most rows allowed (3,000) previews and imports; one more row is refused", async ({ page }) => {
    await sql(
      `insert into products (sku, name_th, name_ja, tax_rate_id, standard_price, stock_quantity)
       select 'BULK-' || g, 'n', 'n', (select id from tax_rates where rate_percentage = 8), 100, 0 from generate_series(1, 3000) g`,
    );
    const csv = (count: number) =>
      ["SKU,Type,Quantity,Note", ...Array.from({ length: count }, (_, i) => `BULK-${i + 1},in,2,`)].join("\n");
    await loginAs(page, "admin");
    await openImport(page);

    await choose(page, "too-many.csv", csv(3001));
    await check(page);
    await expect(page.getByRole("status").filter({ hasText: "Too many rows (3,000 at most per file)" })).toBeVisible();

    await choose(page, "full.csv", csv(3000));
    await check(page);
    await expect(summary(page)).toContainText("3000 rows · 3000 will change");
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 3000 rows" })).toBeVisible({ timeout: 30_000 });
    expect((await sql<{ n: number }>("select count(*)::int n from stock_movements"))[0].n).toBe(3000);
  });

  test("decimals are accepted for products sold by weight and refused for the others", async ({ page }) => {
    await addProduct({ sku: "KG-1", stock: 2.5, soldByWeight: true });
    await addProduct({ sku: "PC-1", stock: 5 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(page, "w.csv", "SKU,Type,Quantity,Note\nKG-1,in,0.786,\nPC-1,in,1.5,");
    await check(page);
    await expect(page.getByRole("row", { name: /PC-1/ })).toContainText("isn't sold by weight");
    await expect(page.getByRole("row", { name: /KG-1/ })).toContainText("2.5 → 3.286");
    await expect(button(page, "Confirm import")).toHaveCount(0);

    await choose(page, "w2.csv", "SKU,Type,Quantity,Note\nKG-1,in,0.786,\nPC-1,in,2,");
    await check(page);
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 2 rows" })).toBeVisible();
    expect(await stockOf("KG-1")).toBe(3.286);
    expect(await stockOf("PC-1")).toBe(7);
  });

  test("a file that can't be used gets a clear message", async ({ page }) => {
    await loginAs(page, "admin");
    await openImport(page);
    const message = (text: string | RegExp) => page.getByRole("status").filter({ hasText: text });

    await choose(page, "notes.pdf", "hello", "application/pdf");
    await check(page);
    await expect(message("Only Excel (.xlsx) or CSV (.csv) files are supported")).toBeVisible();

    await choose(page, "wrong-columns.csv", "Name,Price\nmilk,100");
    await check(page);
    await expect(message("Required columns not found")).toBeVisible();

    await choose(page, "empty.csv", "SKU,Type,Quantity\n");
    await check(page);
    await expect(message("The file has no data rows")).toBeVisible();

    await choose(page, "fake.xlsx", "this is not an excel file", "application/octet-stream");
    await check(page);
    await expect(message("The file can't be read")).toBeVisible();

    await choose(page, "big.csv", `SKU,Type,Quantity\n${"x".repeat(2 * 1024 * 1024 + 10)}`);
    await check(page);
    await expect(message("The file is too big")).toBeVisible();
  });

  test("a file where nothing changes is not imported", async ({ page }) => {
    await addProduct({ sku: "A-1", stock: 5 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(page, "same.csv", "SKU,Type,Quantity,Note\nA-1,count,5,same");
    await check(page);
    await expect(summary(page)).toContainText("0 will change · 1 unchanged");
    await expect(button(page, "Confirm import")).toHaveCount(0);
  });

  test("if the stock changes between Check and Confirm, the file is checked again", async ({ page }) => {
    await addProduct({ sku: "A-1", stock: 5 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(page, "count.csv", "SKU,Type,Quantity,Note\nA-1,count,9,recount");
    await check(page);
    await expect(button(page, "Confirm import")).toBeVisible();

    await sql("update products set stock_quantity = 9 where sku = 'A-1'"); // someone else counted 9
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "No row changes the stock" })).toBeVisible();
    expect(await movementCount()).toBe(0);
  });
});

test.describe("the template file", () => {
  test("downloads as Excel and CSV, and filling in the example rows works as it is", async ({ page }) => {
    await addProduct({ sku: "PT-000001", stock: 1 });
    await addProduct({ sku: "OTHER", stock: 10, barcode: "4901234567894" });
    await loginAs(page, "admin");
    const request = page.context().request;

    const xlsx = await request.get("/api/stock/import/template?format=xlsx");
    expect(xlsx.status()).toBe(200);
    expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
    expect(xlsx.headers()["content-disposition"]).toContain("stock-import-template.xlsx");

    const csv = await request.get("/api/stock/import/template?format=csv");
    expect(csv.status()).toBe(200);
    const csvText = await csv.text();
    expect(csvText).toContain("(SKU)");
    expect(csvText).toContain("PT-000001");

    await openImport(page);
    for (const [name, content] of [["template.xlsx", await xlsx.body()], ["template.csv", Buffer.from(csvText)]] as const) {
      await choose(page, name, content, name.endsWith("csv") ? "text/csv" : "application/octet-stream");
      await check(page);
      await expect(summary(page), name).toContainText("2 rows · 2 will change");
    }
  });

  test("the download links are on the page", async ({ page }) => {
    await loginAs(page, "admin");
    await openImport(page);
    await expect(page.getByRole("link", { name: /Template \.xlsx/ })).toHaveAttribute("href", /format=xlsx/);
    await expect(page.getByRole("link", { name: /\.csv/ })).toHaveAttribute("href", /format=csv/);
  });
});

test.describe("who can import", () => {
  test("Admin sees the button on the product list and it opens the page", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/products");
    await link(page, "Import stock").click();
    await expect(page).toHaveURL(/\/products\/import/);
  });

  test("Staff have no button, no page and no template", async ({ page }) => {
    await loginAs(page, "staff");
    await page.goto("/products");
    await expect(link(page, "Import stock")).toHaveCount(0);
    await page.goto("/products/import");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
    await expect(page.locator("#stock-file")).toHaveCount(0);
    expect((await page.context().request.get("/api/stock/import/template")).status()).toBe(403);
  });

  test("not signed in: the page asks for login and the template answers 401", async ({ page, request }) => {
    await page.goto("/products/import");
    await expect(page).toHaveURL(/\/login/);
    expect((await request.get("/api/stock/import/template", { maxRedirects: 0 })).status()).toBe(401);
  });
});
