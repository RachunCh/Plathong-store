import { expect, test, type Page } from "@playwright/test";
import { addProduct, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const rowOf = (page: Page, sku: string) => page.locator(`[data-testid=product-sales]:visible tr[data-sku="${sku}"]`);

// Two sales today: 5 BAG + 0.5 kg VEG, and 3 BAG (plus a cancelled one with 100 BAG that must not count).
async function seed(userId: string) {
  const bag = await addProduct({ sku: "BAG", nameTh: "ถุงผ้า", nameJa: "エコバッグ", price: 110, stock: 500, taxPercentage: 10 });
  const veg = await addProduct({ sku: "VEG", nameTh: "ผักโขม", nameJa: "ほうれん草", price: 200, stock: 50, soldByWeight: true, taxPercentage: 8 });
  const [t8] = await sql<{ id: string }>("select id from tax_rates where rate_percentage = 8");
  const [t10] = await sql<{ id: string }>("select id from tax_rates where rate_percentage = 10");
  const sale = async (receipt: string, total: number, cancelled = false) =>
    (await sql<{ id: string }>(
      `insert into sales (receipt_number, status, subtotal, total, payment_method, fulfillment, created_by, cancelled_at, cancelled_by, cancel_reason)
       values ($1,$2,$3,$3,'bank_transfer','pickup',$4,$5,$6,$7) returning id`,
      [receipt, cancelled ? "cancelled" : "completed", total, userId, cancelled ? new Date().toISOString() : null, cancelled ? userId : null, cancelled ? "mistake" : null],
    ))[0].id;
  const item = (saleId: string, productId: string, sku: string, qty: number, price: number, taxId: string, rate: number, weight: boolean) =>
    sql(
      `insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, sold_by_weight, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
       values ($1,$2,$3,$3,$3,$4,$5,$6,'standard',$7,$8,$9,1)`,
      [saleId, productId, sku, qty, weight, price, Math.round(price * qty), taxId, rate],
    );
  const s1 = await sale("2026-000001", 650);
  await item(s1, bag, "BAG", 5, 110, t10.id, 10, false);
  await item(s1, veg, "VEG", 0.5, 200, t8.id, 8, true);
  const s2 = await sale("2026-000002", 330);
  await item(s2, bag, "BAG", 3, 110, t10.id, 10, false);
  const s3 = await sale("2026-000003", 11000, true);
  await item(s3, bag, "BAG", 100, 110, t10.id, 10, false);
}

test.describe("sales by product", () => {
  test("an Admin finds it in the menu and sees how many of each product were sold, cancelled sales left out", async ({ page }) => {
    const admin = await loginAs(page, "admin");
    await seed(admin.id);
    await page.getByRole("link", { name: /Sales by Product/ }).first().click();
    await expect(page).toHaveURL(/\/reports\/products/);

    await expect(page.locator("[data-testid=product-sales]:visible tbody tr")).toHaveCount(2);
    await expect(rowOf(page, "BAG").getByTestId("quantity")).toHaveText("8");
    await expect(rowOf(page, "VEG").getByTestId("quantity")).toHaveText("0.5 kg");
    await expect(rowOf(page, "BAG")).toContainText("¥880");
    await expect(page.locator("[data-testid=revenue]:visible")).toHaveText("¥980");
    // Most sold first; sorting by sales amount puts the other order if the amounts differ.
    await expect(page.locator("[data-testid=product-sales]:visible tbody tr").first()).toHaveAttribute("data-sku", "BAG");

    await page.locator("[data-testid=sorts]:visible").getByRole("link", { name: /\(Sales\)$/ }).click();
    await expect(page.locator("[data-testid=sorts]:visible [aria-current=true]")).toContainText("Sales");
    await expect(page.getByRole("link", { name: /Download CSV/ }).first()).toHaveAttribute("href", /\/api\/reports\/products\?from=.*&to=.*&sort=revenue/);
  });

  test("searching one product shows only it, with its days; All products brings the list back", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seed(owner.id);
    await page.goto("/reports/products");
    const box = page.getByRole("combobox", { name: /Look at one product/ });
    await box.fill("ผัก");
    await page.getByRole("listbox").getByRole("option").first().click();
    await expect(page).toHaveURL(/product=/);
    await expect(page.locator("[data-testid=product-sales]:visible tbody tr")).toHaveCount(1);
    await expect(rowOf(page, "VEG").getByTestId("quantity")).toHaveText("0.5 kg");
    await expect(page.locator("[data-testid=product-days]:visible tbody tr").first()).toBeVisible();
    await page.getByRole("link", { name: /All products/ }).first().click();
    await expect(page.locator("[data-testid=product-sales]:visible tbody tr")).toHaveCount(2);
    await expect(page.getByTestId("product-days")).toHaveCount(0);
  });

  test("a product nobody bought in the period says so", async ({ page }) => {
    await loginAs(page, "owner");
    await addProduct({ sku: "NOPE", nameTh: "ไม่มีขาย", stock: 5 });
    await page.goto("/reports/products");
    await expect(page.getByTestId("empty").first()).toBeVisible();
  });

  test("Staff can't open it or download its CSV and don't see it in the menu", async ({ page }) => {
    await loginAs(page, "staff");
    await expect(page.getByRole("link", { name: /Sales by Product/ })).toHaveCount(0);
    await page.goto("/reports/products");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
    expect((await page.request.get("/api/reports/products")).status()).toBe(403);
  });
});
