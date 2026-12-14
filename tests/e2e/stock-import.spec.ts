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
    await expect(page.getByRole("status").filter({ hasText: "No row creates a product or changes the stock" })).toBeVisible();
    expect(await movementCount()).toBe(0);
  });
});

test.describe("the template file", () => {
  test("the downloaded template is empty (examples are on their own sheet), so importing it by accident changes nothing", async ({ page }) => {
    await addProduct({ sku: "PT-000001", stock: 1 });
    await loginAs(page, "admin");
    const request = page.context().request;

    const xlsx = await request.get("/api/stock/import/template?format=xlsx");
    expect(xlsx.status()).toBe(200);
    expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
    expect(xlsx.headers()["content-disposition"]).toContain("product-import-template.xlsx");
    const csv = await request.get("/api/stock/import/template?format=csv");
    expect(csv.status()).toBe(200);
    const csvText = await csv.text();
    expect(csvText).toContain("(SKU)");
    expect(csvText).not.toContain("PT-000001");
    expect(csvText.trim().split(/\r?\n/)).toHaveLength(1); // the header line only

    await openImport(page);
    for (const [name, content] of [["template.xlsx", await xlsx.body()], ["template.csv", Buffer.from(csvText)]] as const) {
      await choose(page, name, content, name.endsWith("csv") ? "text/csv" : "application/octet-stream");
      await check(page);
      await expect(page.getByRole("status").filter({ hasText: /no data rows/i }), name).toBeVisible();
      await expect(button(page, "Confirm import")).toHaveCount(0);
    }
    expect(await stockOf("PT-000001")).toBe(1);
    expect(await sql("select 1 from products")).toHaveLength(1);
  });

  test("the rows on the Example sheet are valid: copied to the Products sheet they create two products and change two", async ({ page }) => {
    await addProduct({ sku: "PT-000001", stock: 1 });
    await addProduct({ sku: "OTHER", stock: 10, barcode: "4909876543210" });
    await loginAs(page, "admin");
    const response = await page.context().request.get("/api/stock/import/template?format=xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await response.body()) as unknown as ArrayBuffer);
    const example = workbook.getWorksheet("ตัวอย่าง")!;
    const products = workbook.getWorksheet("สินค้า")!;
    expect(example.rowCount).toBe(5); // the header and four examples
    example.eachRow((row, number) => {
      if (number > 1) products.addRow((row.values as unknown[]).slice(1));
    });

    await openImport(page);
    await choose(page, "filled.xlsx", Buffer.from(await workbook.xlsx.writeBuffer()), "application/octet-stream");
    await check(page);
    await expect(summary(page)).toContainText("4 rows · 4 will change (2 new products) · 0 unchanged · 0 with problems");
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 4 rows, 2 new products" })).toBeVisible();
    expect(
      await sql("select sku, barcode, name_th, name_ja, standard_price, stock_quantity::float stock, low_stock_threshold::float low, sold_by_weight from products where sku like 'PT-0001%' order by sku"),
    ).toEqual([
      { sku: "PT-000101", barcode: "4901234567894", name_th: "ข้าวหอมมะลิ 5 กก.", name_ja: "ジャスミン米 5kg", standard_price: 1980, stock: 24, low: 5, sold_by_weight: false },
      { sku: "PT-000102", barcode: null, name_th: "หมูสไลซ์", name_ja: "豚肉スライス", standard_price: 4000, stock: 10.5, low: 0, sold_by_weight: true },
    ]);
    // The examples also show a pack (a box of 4, a 0.25 kg bag), so they are valid too.
    expect(await sql("select p.sku, k.contents::float c, k.price from product_packs k join products p on p.id = k.product_id order by p.sku")).toEqual([
      { sku: "PT-000101", c: 4, price: 7500 }, { sku: "PT-000102", c: 0.25, price: 1200 },
    ]);
    expect(await stockOf("PT-000001")).toBe(25);
    expect(await stockOf("OTHER")).toBe(37);
  });

  test("the Excel template has the product columns and a Help sheet", async ({ page }) => {
    await loginAs(page, "admin");
    const response = await page.context().request.get("/api/stock/import/template?format=xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await response.body()) as unknown as ArrayBuffer);
    const headers = (workbook.worksheets[0].getRow(1).values as string[]).filter(Boolean).map((h) => h.match(/\(([^()]*)\)$/)?.[1]);
    expect(headers).toEqual(["SKU", "Barcode", "Name TH", "Name JA", "Category", "Price", "Cost", "Tax rate", "Sold by weight", "Low stock alert", "Pack name", "Pack contents", "Pack price", "Pack barcode", "Type", "Quantity", "Note"]);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["สินค้า", "ตัวอย่าง", "วิธีใช้"]);
    // The Help sheet explains every column (the pack ones too), in Thai and Japanese.
    const help = workbook.getWorksheet("วิธีใช้")!;
    const cells = (column: number) => help.getColumn(column).values.filter(Boolean).join("\n");
    for (const word of ["รหัสสินค้า", "ราคาทุน", "หน่วยสินค้า", "บาร์โค้ดแพ็ค", "ประเภท"]) expect(cells(1) + cells(2), word).toContain(word);
    for (const word of ["パック入数", "パック価格", "仕入原価"]) expect(cells(1) + cells(3), word).toContain(word);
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
    await link(page, "Import products").click();
    await expect(page).toHaveURL(/\/products\/import/);
  });

  test("Staff have no button, no page and no template", async ({ page }) => {
    await loginAs(page, "staff");
    await page.goto("/products");
    await expect(link(page, "Import products")).toHaveCount(0);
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

const HEADER = "SKU,Barcode,Name TH,Name JA,Category,Price,Cost,Tax rate,Sold by weight,Low stock alert,Type,Quantity,Note";

test.describe("creating products from a file", () => {
  test("opening Import products again after an import starts clean, not with the last result", async ({ page }) => {
    await addProduct({ sku: "OLD-1", stock: 5 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(page, "stock.csv", [HEADER, "OLD-1,,,,,,,,,,in,3,Delivery"].join("\n"));
    await check(page);
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: /Imported 1 rows/ })).toBeVisible();

    // Leave and come back by clicking (not a fresh page load, which would hide the problem).
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Products\)/ }).first().click();
    await page.getByRole("link", { name: /\(Import products\)/ }).click();
    await expect(page.locator("#stock-file")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /Imported/ })).toHaveCount(0);
    await expect(button(page, "Check file")).toBeVisible();
  });

  test("pack columns create the product's pack; a wrong pack name stops the whole file", async ({ page }) => {
    await loginAs(page, "admin");
    await openImport(page);
    const header = "SKU,Barcode,Name TH,Name JA,Category,Price,Cost,Tax rate,Sold by weight,Low stock alert,Pack name,Pack contents,Pack price,Pack barcode,Type,Quantity,Note";
    await choose(page, "packs.csv", [header, "BEAN,,ถั่ว,豆,,350,200,8,,,กล่อง,10,3000,4900000000012,in,25,", "MEAT,,ลูกชิ้น,肉団子,,4000,2500,8,yes,,ถุง,0.25,1200,,in,5,"].join("\n"));
    await check(page);
    await expect(page.getByRole("row", { name: /BEAN/ }).getByTestId("import-pack")).toHaveText("กล่อง (10) ¥3,000");
    await expect(page.getByRole("row", { name: /MEAT/ }).getByTestId("import-pack")).toHaveText("ถุง (0.25 kg) ¥1,200");
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 2 rows, 2 new products" })).toBeVisible();
    expect(await sql("select p.sku, k.contents::float c, k.price, k.barcode from product_packs k join products p on p.id = k.product_id order by p.sku")).toEqual([
      { sku: "BEAN", c: 10, price: 3000, barcode: "4900000000012" },
      { sku: "MEAT", c: 0.25, price: 1200, barcode: null },
    ]);

    await openImport(page);
    await choose(page, "bad.csv", [header, "BAD,,ก,あ,,100,50,8,,,ไม่มีหน่วยนี้,10,900,,in,1,"].join("\n"));
    await check(page);
    await expect(summary(page)).toContainText("1 with problems");
    await expect(page.getByRole("row", { name: /BAD/ })).toContainText("No such pack name");
  });

  test("new SKUs are shown as new products in the preview, saved only after Confirm, and appear everywhere", async ({ page }) => {
    await sql("insert into categories (name_th, name_ja, sort_order) values ('ข้าว', '米', 1)");
    await addProduct({ sku: "OLD-1", stock: 5, price: 300 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(
      page,
      "products.csv",
      [
        HEADER,
        "NEW-1,4901111111111,ข้าวหอม,香り米,米,1980,50,8,no,5,in,24,First delivery",
        "NEW-2,,เบียร์,ビール,,350,50,10,,,,12,",
        "OLD-1,,,,,,,,,,in,3,Delivery",
      ].join("\n"),
    );
    await check(page);

    await expect(summary(page)).toContainText("3 rows · 3 will change (2 new products) · 0 unchanged · 0 with problems");
    const newRow = page.getByRole("row", { name: /NEW-1/ });
    await expect(newRow).toContainText("New product");
    await expect(newRow).toContainText("¥1,980");
    await expect(newRow).toContainText("0 → 24");
    await expect(page.getByRole("row", { name: /NEW-2/ })).toContainText("¥350");
    await expect(page.getByRole("row", { name: /OLD-1/ })).toContainText("5 → 8");
    await expect(page.getByRole("row", { name: /OLD-1/ })).not.toContainText("New product");
    // The preview saved nothing.
    expect(await sql("select 1 from products where sku like 'NEW-%'")).toHaveLength(0);

    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 3 rows, 2 new products, skipped 0" })).toBeVisible();

    expect(
      await sql("select p.sku, p.barcode, p.standard_price, p.stock_quantity::float stock, p.low_stock_threshold::float low, p.is_active, c.name_th category, t.rate_percentage::float rate from products p join tax_rates t on t.id = p.tax_rate_id left join categories c on c.id = p.category_id where p.sku like 'NEW-%' order by p.sku"),
    ).toEqual([
      { sku: "NEW-1", barcode: "4901111111111", standard_price: 1980, stock: 24, low: 5, is_active: true, category: "ข้าว", rate: 8 },
      { sku: "NEW-2", barcode: null, standard_price: 350, stock: 12, low: 0, is_active: true, category: null, rate: 10 },
    ]);
    // The existing product only got its stock changed.
    expect((await sql("select standard_price, stock_quantity::float stock from products where sku = 'OLD-1'"))[0]).toMatchObject({ standard_price: 300, stock: 8 });
    expect(await sql("select 1 from audit_logs where action = 'product.create'")).toHaveLength(2);
    expect((await sql<{ after_data: { created: number } }>("select after_data from audit_logs where action = 'inventory.import'"))[0].after_data.created).toBe(2);

    // The new product is on the product list and its history starts with the opening stock.
    await page.goto("/products");
    await expect(page.getByText("NEW-1").first()).toBeVisible();
    const [{ id }] = await sql<{ id: string }>("select id from products where sku = 'NEW-1'");
    await page.goto(`/products/${id}/stock`);
    await expect(page.getByRole("row", { name: /First delivery/ })).toContainText("+24");
  });

  test("an Excel file with real numbers in the cells creates a weight product with decimals", async ({ page }) => {
    await loginAs(page, "admin");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Products");
    sheet.addRow(HEADER.split(","));
    sheet.addRow(["MEAT-1", "", "หมูสไลซ์", "豚肉スライス", "", 1200, 800, 8, "yes", "", "in", 10.5, "Opening"]);
    sheet.addRow(["BAG-1", "", "ถุงผ้า", "エコバッグ", "", 110, 60, 10, "no", 3, "in", 40, ""]);
    await openImport(page);
    await choose(page, "p.xlsx", Buffer.from(await workbook.xlsx.writeBuffer()), "application/octet-stream");
    await check(page);
    await expect(summary(page)).toContainText("2 rows · 2 will change (2 new products)");
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 2 rows, 2 new products" })).toBeVisible();
    expect(await sql("select sku, standard_price, stock_quantity::float stock, sold_by_weight, low_stock_threshold::float low from products order by sku")).toEqual([
      { sku: "BAG-1", standard_price: 110, stock: 40, sold_by_weight: false, low: 3 },
      { sku: "MEAT-1", standard_price: 1200, stock: 10.5, sold_by_weight: true, low: 0 },
    ]);
  });

  test("problems are shown on their rows; nothing is created and Confirm is not offered", async ({ page }) => {
    await sql("insert into categories (name_th, name_ja, sort_order) values ('ข้าว', '米', 1)");
    await addProduct({ sku: "TAKEN", barcode: "4902222222222" });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(
      page,
      "bad.csv",
      [
        HEADER,
        "GOOD-1,,ดี,良い,,100,50,8,,,in,1,",
        "BAD-NAME,,,,,100,50,8,,,in,1,",
        "BAD-PRICE,,ก,あ,,0,50,8,,,in,1,",
        "BAD-TAX,,ก,あ,,100,50,5,,,in,1,",
        "BAD-CAT,,ก,あ,Drinks,100,50,8,,,in,1,",
        "BAD-WEIGHT,,ก,あ,,100,50,8,maybe,,in,1,",
        "BAD-BARCODE,4902222222222,ก,あ,,100,50,8,,,in,1,",
        "BAD DECIMAL,,ก,あ,,100,50,8,,,in,1.5,",
        "ZZ-UNKNOWN,,,,,,,,,,in,1,",
        "TAKEN,,ผักกาดขาว,白菜,,1122,50,8,yes,4,count,37,Counted on the shelf",
      ].join("\n"),
    );
    await check(page);
    await expect(summary(page)).toContainText("10 rows · 1 will change (1 new products) · 0 unchanged · 9 with problems");
    await expect(page.getByRole("row", { name: /BAD-NAME/ })).toContainText("needs both the Thai and the Japanese name");
    await expect(page.getByRole("row", { name: /BAD-PRICE/ })).toContainText("Price must be a whole yen amount above ¥0");
    await expect(page.getByRole("row", { name: /BAD-TAX/ })).toContainText("This tax rate isn't set up");
    await expect(page.getByRole("row", { name: /BAD-CAT/ })).toContainText("No such category");
    await expect(page.getByRole("row", { name: /BAD-WEIGHT/ })).toContainText("Sold by weight must be yes or no");
    await expect(page.getByRole("row", { name: /BAD-BARCODE/ })).toContainText("This barcode already exists");
    await expect(page.getByRole("row", { name: /BAD DECIMAL/ })).toContainText("SKU can't contain spaces");
    await expect(page.getByRole("row", { name: /ZZ-UNKNOWN/ })).toContainText("to create a new product, fill in its names and price");
    // A SKU that belongs to another product is refused (it must not change that product's stock).
    await expect(page.getByRole("row", { name: /TAKEN/ })).toContainText("already belongs to a different product");
    await expect(button(page, "Confirm import")).toHaveCount(0);
    expect(await sql("select 1 from products where sku <> 'TAKEN'")).toHaveLength(0);
    expect((await sql<{ stock_quantity: number }>("select stock_quantity from products where sku = 'TAKEN'"))[0].stock_quantity).toBe(0);
  });

  test("someone who can adjust stock but not set prices can't create products", async ({ page }) => {
    await sql("delete from role_permissions where role_id = (select id from roles where code = 'admin') and permission_id = (select id from permissions where code = 'product.price.edit')");
    await addProduct({ sku: "OLD-1", stock: 5 });
    await loginAs(page, "admin");
    await openImport(page);
    await choose(page, "mixed.csv", [HEADER, "NEW-1,,ก,あ,,100,50,8,,,in,1,", "OLD-1,,,,,,,,,,in,2,"].join("\n"));
    await check(page);
    await expect(page.getByRole("row", { name: /NEW-1/ })).toContainText("You don't have permission");
    await expect(button(page, "Confirm import")).toHaveCount(0);

    // The same person can still import stock changes.
    await choose(page, "stock.csv", "SKU,Type,Quantity,Note\nOLD-1,in,2,Delivery");
    await check(page);
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 1 rows, skipped 0" })).toBeVisible();
    expect(await stockOf("OLD-1")).toBe(7);
  });

  test("a file that is confirmed twice does not create the product twice", async ({ page }) => {
    await loginAs(page, "admin");
    await openImport(page);
    const file = [HEADER, "ONCE-1,,ก,あ,,100,50,8,,,in,5,"].join("\n");
    await choose(page, "once.csv", file);
    await check(page);
    await button(page, "Confirm import").click();
    await expect(page.getByRole("status").filter({ hasText: "Imported 1 rows, 1 new products" })).toBeVisible();

    await choose(page, "once.csv", file);
    await check(page);
    // The SKU exists now, so the second run is a stock-in of the existing product, not a duplicate.
    await expect(page.getByRole("row", { name: /ONCE-1/ })).toContainText("5 → 10");
    expect(await sql("select 1 from products where sku = 'ONCE-1'")).toHaveLength(1);
  });
});
