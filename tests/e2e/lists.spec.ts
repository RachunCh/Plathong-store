import { expect, test, type Page } from "@playwright/test";
import { addGroup, addProduct, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

// Table rows on screen (without the "loading more" marker row).
const rows = (page: Page) => page.locator("tbody tr:visible:not([data-testid=more-rows])");
const marker = (page: Page) => page.locator("tr[data-testid=more-rows]:visible");

// Scrolls the last row into view, which makes the next batch load.
async function scrollUntil(page: Page, count: number) {
  await expect(async () => {
    await rows(page).last().scrollIntoViewIfNeeded();
    expect(await rows(page).count()).toBeGreaterThanOrEqual(count);
  }).toPass({ timeout: 15_000 });
}

const addManyProducts = (count: number, active = true) =>
  sql(
    `insert into products (sku, name_th, name_ja, tax_rate_id, standard_price, stock_quantity, low_stock_threshold, is_active)
     select 'BULK-' || lpad(g::text, 3, '0'), 'สินค้า ' || g, '商品 ' || g,
            (select id from tax_rates where rate_percentage = 8), 100, 5, 0, $2::boolean
     from generate_series(1, $1::int) g`,
    [count, active],
  );

test.describe("products", () => {
  test("show the first 25, then load more while scrolling, in order and without repeats", async ({ page }) => {
    await addManyProducts(60);
    await loginAs(page, "admin");
    await page.goto("/products");
    await expect(page.getByText("(60 products)")).toBeVisible();
    await expect(rows(page)).toHaveCount(25);
    await expect(marker(page)).toBeAttached();

    await scrollUntil(page, 60);
    await expect(rows(page)).toHaveCount(60);
    await expect(marker(page)).toHaveCount(0); // nothing more to load

    const skus = await rows(page).locator("td.font-mono").allInnerTexts();
    expect(skus).toEqual([...skus].sort());
    expect(new Set(skus).size).toBe(60);
    expect(await page.locator("nav[aria-label=Pages]").count()).toBe(0);
  });

  test("a short list has nothing to load", async ({ page }) => {
    await addManyProducts(10);
    await loginAs(page, "admin");
    await page.goto("/products");
    await expect(rows(page)).toHaveCount(10);
    await expect(marker(page)).toHaveCount(0);
  });

  test("the filters apply to the rows that load later", async ({ page }) => {
    await addManyProducts(40, false); // inactive
    await sql("update products set is_active = true where sku in ('BULK-001', 'BULK-040')");
    await addProduct({ sku: "ACTIVE-1" });
    await loginAs(page, "admin");

    await page.goto("/products?status=inactive");
    await expect(rows(page)).toHaveCount(25);
    await scrollUntil(page, 38);
    await expect(rows(page)).toHaveCount(38);
    const skus = await rows(page).locator("td.font-mono").allInnerTexts();
    expect(skus).not.toContain("BULK-001");
    expect(skus).not.toContain("ACTIVE-1");

    await page.goto("/products?q=BULK-04");
    await expect(rows(page)).toHaveCount(1);
  });

  test("a row added while you scroll is not shown twice", async ({ page }) => {
    await addManyProducts(60);
    await loginAs(page, "admin");
    await page.goto("/products");
    await expect(rows(page)).toHaveCount(25);
    // Sorts before everything, which pushes the old rows down by one.
    await addProduct({ sku: "A-FIRST" });
    await scrollUntil(page, 60);
    await expect(marker(page)).toHaveCount(0);
    const skus = await rows(page).locator("td.font-mono").allInnerTexts();
    expect(new Set(skus).size).toBe(skus.length);
    expect(skus.filter((sku) => sku === "BULK-025")).toHaveLength(1);
  });

  test("rows that load later keep their buttons, and Staff still get no Edit button", async ({ page }) => {
    await addManyProducts(30);
    await loginAs(page, "staff");
    await page.goto("/products");
    await scrollUntil(page, 30);
    await expect(rows(page)).toHaveCount(30);
    await expect(rows(page).getByRole("link", { name: /\(Edit\)/ })).toHaveCount(0);
    await expect(rows(page).last().getByRole("link", { name: /\(Stock\)|^\d+$/ })).toBeVisible();
  });

  test("the list is fresh after saving a product (no old rows kept)", async ({ page }) => {
    await addManyProducts(30);
    await loginAs(page, "admin");
    await page.goto("/products");
    await scrollUntil(page, 30);
    await sql("update products set name_th = 'ชื่อใหม่ล่าสุด' where sku = 'BULK-028'");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Dashboard\)/ }).click();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Products\)/ }).click();
    await scrollUntil(page, 30);
    await expect(page.getByText("ชื่อใหม่ล่าสุด")).toBeVisible();
  });

  test("works on a phone-sized screen @mobile", async ({ page }) => {
    await addManyProducts(40);
    await loginAs(page, "admin");
    await page.goto("/products");
    await scrollUntil(page, 40);
    await expect(rows(page)).toHaveCount(40);
  });
});

test.describe("customers", () => {
  test("load more while scrolling, and the filters apply", async ({ page }) => {
    const retail = await addGroup("Retail");
    const wholesale = await addGroup("Wholesale");
    await sql(
      `insert into customers (name, phone, customer_group_id)
       select 'Customer ' || lpad(g::text, 3, '0'), '090' || lpad(g::text, 8, '0'), case when g % 2 = 0 then $1::uuid else $2::uuid end
       from generate_series(1, 60) g`,
      [retail, wholesale],
    );
    await loginAs(page, "admin");

    await page.goto("/customers");
    await expect(page.getByText("(60 customers)")).toBeVisible();
    await expect(rows(page)).toHaveCount(25);
    await scrollUntil(page, 60);
    await expect(rows(page)).toHaveCount(60);
    await expect(marker(page)).toHaveCount(0);

    await page.goto(`/customers?group=${wholesale}`);
    await expect(rows(page)).toHaveCount(25);
    await scrollUntil(page, 30);
    await expect(rows(page)).toHaveCount(30);
    await expect(rows(page).filter({ hasText: "Retail" })).toHaveCount(0);
  });
});

test.describe("categories", () => {
  test("load more while scrolling", async ({ page }) => {
    await sql(
      `insert into categories (name_th, name_ja, sort_order)
       select 'หมวด ' || lpad(g::text, 3, '0'), 'カテゴリ ' || g, g from generate_series(1, 40) g`,
    );
    await loginAs(page, "admin");
    await page.goto("/categories");
    await expect(rows(page)).toHaveCount(25);
    await scrollUntil(page, 40);
    await expect(rows(page)).toHaveCount(40);
    await expect(marker(page)).toHaveCount(0);
    const orders = await rows(page).locator("td:first-child").allInnerTexts();
    expect(orders.map(Number)).toEqual(Array.from({ length: 40 }, (_, index) => index + 1));
  });
});

test.describe("stock history", () => {
  test("loads older entries while scrolling, newest first", async ({ page }) => {
    const id = await addProduct({ sku: "H-1", stock: 0 });
    const admin = await loginAs(page, "admin");
    await sql(
      `insert into stock_movements (product_id, reason, quantity_change, quantity_after, created_by, created_at)
       select $1::uuid, 'stock_in', 1, g, $2::uuid, now() - make_interval(mins => 100 - g) from generate_series(1, 50) g`,
      [id, admin.id],
    );
    await page.goto(`/products/${id}/stock`);
    await expect(rows(page)).toHaveCount(20);
    await scrollUntil(page, 50);
    await expect(rows(page)).toHaveCount(50);
    await expect(marker(page)).toHaveCount(0);
    const after = (await rows(page).locator("td:nth-child(4)").allInnerTexts()).map(Number);
    expect(after).toEqual(Array.from({ length: 50 }, (_, index) => 50 - index));
  });
});

test.describe("when loading fails", () => {
  test("a Retry button appears and works", async ({ page }) => {
    await addManyProducts(40);
    await loginAs(page, "admin");
    let blocked = true;
    // The next batch is a Server Action: a POST to the same page.
    await page.route("**/products", async (route) => {
      if (route.request().method() === "POST" && blocked) return route.abort();
      return route.continue();
    });
    await page.goto("/products");
    await expect(async () => {
      await marker(page).scrollIntoViewIfNeeded();
      await expect(marker(page).getByRole("button", { name: /Retry/ })).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });

    blocked = false;
    await marker(page).getByRole("button", { name: /Retry/ }).click();
    await expect(rows(page)).toHaveCount(40);
  });
});
