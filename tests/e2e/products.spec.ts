import { expect, test, type Page } from "@playwright/test";
import { addCategory, addGroup, addProduct, addUser, button, link, login, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

// One valid 1x1 PNG; the browser shrinks and converts it before upload.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function fillProduct(
  page: Page,
  values: { sku?: string; nameTh?: string; nameJa?: string; price?: string; cost?: string; barcode?: string; quantity?: string; threshold?: string },
) {
  const set = async (name: string, value: string | undefined) => {
    if (value !== undefined) await page.locator(`input[name="${name}"]`).fill(value);
  };
  await set("sku", values.sku);
  await set("barcode", values.barcode);
  await set("nameTh", values.nameTh ?? "ลูกชิ้นหมู");
  await set("nameJa", values.nameJa ?? "豚肉団子");
  await set("standardPrice", values.price ?? "200");
  // The cost is required now, so a product made by the form always gets one.
  await set("costPrice", values.cost ?? "120");
  await set("quantity", values.quantity);
  await set("lowStockThreshold", values.threshold);
}

async function openNewProduct(page: Page) {
  await page.goto("/products/new");
  // The code is fetched fresh when the form opens.
  await expect(page.locator('input[name="sku"]')).not.toHaveValue("");
}

const save = (page: Page) => button(page, "Add product").click();

test.describe("adding a product", () => {
  test("pre-fills the next free code and the default tax rate; codes count up", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await expect(page.locator('input[name="sku"]')).toHaveValue("PT-000001");
    await expect(page.locator('select[name="taxRateId"] option:checked')).toContainText("8%");

    await fillProduct(page, {});
    await save(page);
    await expect(page).toHaveURL(/\/products\?saved=created/);
    await expect(page.getByRole("row", { name: /PT-000001/ })).toBeVisible();

    await openNewProduct(page);
    await expect(page.locator('input[name="sku"]')).toHaveValue("PT-000002");
  });

  test("saves the opening quantity as a stock-in and the chosen alert level", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await fillProduct(page, { quantity: "40", threshold: "10", barcode: "4901234567894" });
    await save(page);
    await expect(page).toHaveURL(/saved=created/);
    const [product] = await sql<{ stock_quantity: number; low_stock_threshold: number; barcode: string }>(
      "select stock_quantity, low_stock_threshold, barcode from products",
    );
    expect(product).toEqual({ stock_quantity: 40, low_stock_threshold: 10, barcode: "4901234567894" });
    expect(await sql("select reason, quantity_change from stock_movements")).toEqual([{ reason: "stock_in", quantity_change: 40 }]);
  });

  test("an automatic code that someone else took meanwhile is replaced by the next free one", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await expect(page.locator('input[name="sku"]')).toHaveValue("PT-000001");
    await addProduct({ sku: "PT-000001" }); // another person saves first
    await fillProduct(page, { nameTh: "ของใหม่" });
    await save(page);
    await expect(page).toHaveURL(/saved=created/);
    expect((await sql<{ sku: string }>("select sku from products order by sku")).map((r) => r.sku)).toEqual(["PT-000001", "PT-000002"]);
  });

  test("a code you typed yourself is never replaced: a duplicate is an error", async ({ page }) => {
    await loginAs(page, "admin");
    await addProduct({ sku: "RICE" });
    await openNewProduct(page);
    await fillProduct(page, { sku: "rice" });
    await save(page);
    await expect(page).toHaveURL(/\/products\/new/);
    await expect(page.getByText(/This SKU already exists/)).toBeVisible();
    expect(await sql("select 1 from products")).toHaveLength(1);
  });

  test("shows a message for each invalid field and keeps what was typed", async ({ page }) => {
    await loginAs(page, "admin");
    await addProduct({ sku: "OTHER", barcode: "999" });
    await openNewProduct(page);
    await fillProduct(page, { nameTh: "ก", price: "0", cost: "abc", quantity: "-1", barcode: "999" });
    await save(page);
    await expect(page.getByText(/Price must be a whole yen amount above ¥0/)).toBeVisible();
    await expect(page.getByText(/Cost price must be a whole number/)).toBeVisible();
    await expect(page.getByText(/Quantity must be a whole number/)).toBeVisible();
    await expect(page.locator('input[name="nameTh"]')).toHaveValue("ก");
    await expect(page.locator('input[name="standardPrice"]')).toHaveValue("0");

    await fillProduct(page, { price: "100", cost: "10", quantity: "0", barcode: "999" });
    await save(page);
    await expect(page.getByText(/This barcode already exists/)).toBeVisible();
  });

  test("works on a phone-sized screen @mobile", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await fillProduct(page, {});
    await save(page);
    await expect(page).toHaveURL(/saved=created/);
  });
});

test.describe("editing a product", () => {
  test("saves changes and special prices, and reopening shows what was saved", async ({ page }) => {
    await loginAs(page, "admin");
    const vip = await addGroup("VIP");
    await addProduct({ sku: "RICE", nameTh: "ข้าว", price: 300 });

    await page.goto("/products");
    await page.getByRole("row", { name: /RICE/ }).getByRole("link", { name: /Edit/ }).click();
    await page.locator('input[name="nameTh"]').fill("ข้าวหอม");
    await page.locator('input[name="standardPrice"]').fill("350");
    await page.locator(`input[name="groupPrice:${vip}"]`).fill("320");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);

    await page.getByRole("row", { name: /RICE/ }).getByRole("link", { name: /Edit/ }).click();
    await expect(page.locator('input[name="nameTh"]')).toHaveValue("ข้าวหอม");
    await expect(page.locator('input[name="standardPrice"]')).toHaveValue("350");
    await expect(page.locator(`input[name="groupPrice:${vip}"]`)).toHaveValue("320");

    const audit = (await sql<{ action: string }>("select action from audit_logs where action like 'product.%' order by created_at")).map((r) => r.action);
    expect(audit).toEqual(["product.update", "product.price_update"]);
  });

  test("clearing a special price removes it (the standard price applies)", async ({ page }) => {
    await loginAs(page, "admin");
    const vip = await addGroup("VIP");
    const id = await addProduct({ sku: "RICE" });
    await sql("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,50)", [id, vip]);
    await page.goto(`/products/${id}`);
    await page.locator(`input[name="groupPrice:${vip}"]`).fill("");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect(await sql("select 1 from product_group_prices")).toHaveLength(0);
  });

  test("a product can be deactivated and then no longer appears in search suggestions", async ({ page }) => {
    await loginAs(page, "admin");
    const id = await addProduct({ sku: "RICE", nameTh: "ข้าว" });
    const suggest = () => page.evaluate(async () => (await (await fetch("/api/products/suggest?q=rice")).json()).length);
    await page.goto("/products");
    expect(await suggest()).toBe(1);
    await page.goto(`/products/${id}`);
    await page.locator('input[name="isActive"]').uncheck();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect(await suggest()).toBe(0);
    await expect(page.getByRole("row", { name: /RICE/ })).toContainText("Off");
  });

  test("the tax rate of an existing product is kept even when the default differs", async ({ page }) => {
    await loginAs(page, "admin");
    const id = await addProduct({ sku: "OLD", taxPercentage: 10 });
    await page.goto(`/products/${id}`);
    await expect(page.locator('select[name="taxRateId"] option:checked')).toContainText("10%");
  });
});

test.describe("cost price", () => {
  async function dropPermission(role: "admin" | "owner", codes: string[]) {
    await sql(
      `delete from role_permissions where role_id = (select id from roles where code = $1)
       and permission_id in (select id from permissions where code = any($2))`,
      [role, codes],
    );
  }

  test("an Admin (with the permission) sees and changes it; it is audited separately, and it can't be cleared", async ({ page }) => {
    await loginAs(page, "admin");
    const id = await addProduct({ sku: "RICE", cost: 100 });
    await page.goto(`/products/${id}`);
    await expect(page.locator('input[name="costPrice"]')).toHaveValue("100");
    await page.locator('input[name="costPrice"]').fill("150");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await sql<{ cost_price: number }>("select cost_price from products"))[0].cost_price).toBe(150);

    // Required: an empty box is stopped by the browser, spaces only by the server.
    await page.goto(`/products/${id}`);
    await page.locator('input[name="costPrice"]').fill("   ");
    await button(page, "Save").click();
    await expect(page.getByText("This field is required")).toBeVisible();
    expect((await sql<{ cost_price: number }>("select cost_price from products"))[0].cost_price).toBe(150);

    const costAudit = await sql<{ before_data: { costPrice: number | null }; after_data: { costPrice: number | null } }>(
      "select before_data, after_data from audit_logs where action = 'product.cost_update' order by created_at",
    );
    expect(costAudit.map((r) => [r.before_data.costPrice, r.after_data.costPrice])).toEqual([[100, 150]]);
    // The general entries never carry the cost.
    expect(await sql("select 1 from audit_logs where action in ('product.create','product.update') and (before_data::text like '%costPrice%' or after_data::text like '%costPrice%')")).toHaveLength(0);
  });

  test("without the permission the field is not on the page or in the data sent, and a forged value is ignored", async ({ page }) => {
    await dropPermission("admin", ["product.cost.view", "product.cost.edit"]);
    await loginAs(page, "admin");
    const id = await addProduct({ sku: "RICE", cost: 123456 });
    await page.goto(`/products/${id}`);
    await expect(page.locator('input[name="nameTh"]')).toBeVisible();
    await expect(page.locator('input[name="costPrice"]')).toHaveCount(0);

    const raw = await (await page.request.get(`/products/${id}`)).text();
    expect(raw).not.toContain("costPrice");
    expect(raw).not.toContain("123456");

    await page.evaluate(() => {
      const form = document.querySelector("form:has(input[name=sku])")!;
      const input = document.createElement("input");
      input.type = "hidden"; input.name = "costPrice"; input.value = "1";
      form.appendChild(input);
    });
    await page.locator('input[name="nameTh"]').fill("เปลี่ยนชื่อ");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    const [row] = await sql<{ name_th: string; cost_price: number }>("select name_th, cost_price from products");
    expect(row).toEqual({ name_th: "เปลี่ยนชื่อ", cost_price: 123456 });
  });

  test("with view only the field is read-only and a forged change is ignored", async ({ page }) => {
    await dropPermission("admin", ["product.cost.edit"]);
    await loginAs(page, "admin");
    const id = await addProduct({ sku: "RICE", cost: 80 });
    await page.goto(`/products/${id}`);
    const field = page.locator('input[name="costPrice"]');
    await expect(field).toHaveValue("80");
    await expect(field).toHaveAttribute("readonly", "");
    await page.evaluate(() => { (document.querySelector('input[name="costPrice"]') as HTMLInputElement).removeAttribute("readonly"); });
    await field.fill("5");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await sql<{ cost_price: number }>("select cost_price from products"))[0].cost_price).toBe(80);
  });

  test("the cost is required on a new product: marked required, refused when blank, and saved when given", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await expect(page.locator('input[name="costPrice"]')).toHaveAttribute("required", "");
    await expect(page.getByText(/Cost price, tax included/)).toBeVisible();
    await fillProduct(page, { cost: "   " });
    await save(page);
    await expect(page.getByText("This field is required")).toBeVisible();
    expect(await sql("select 1 from products")).toHaveLength(0);
    await fillProduct(page, { cost: "0" }); // 0 is fine, for gifts
    await save(page);
    await expect(page).toHaveURL(/saved=created/);
    expect((await sql<{ cost_price: number | null }>("select cost_price from products"))[0].cost_price).toBe(0);
  });

  test("an old product that has no cost yet must be given one the next time it is saved", async ({ page }) => {
    await loginAs(page, "admin");
    const id = await addProduct({ sku: "OLD", cost: null });
    await page.goto(`/products/${id}`);
    await expect(page.locator('input[name="costPrice"]')).toHaveValue("");
    await page.locator('input[name="nameTh"]').fill("ชื่อใหม่");
    await page.locator('input[name="costPrice"]').fill("  ");
    await button(page, "Save").click();
    await expect(page.getByText("This field is required")).toBeVisible();
    await page.locator('input[name="costPrice"]').fill("75");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await sql<{ cost_price: number }>("select cost_price from products"))[0].cost_price).toBe(75);
    const audit = await sql<{ before_data: { costPrice: number | null }; after_data: { costPrice: number } }>("select before_data, after_data from audit_logs where action = 'product.cost_update'");
    expect(audit.map((r) => [r.before_data.costPrice, r.after_data.costPrice])).toEqual([[null, 75]]);
  });

  test("someone who may not set costs can't add products at all (no button, and the page says no access), but can still edit the others' details", async ({ page }) => {
    await dropPermission("admin", ["product.cost.view", "product.cost.edit"]);
    await loginAs(page, "admin");
    const id = await addProduct({ sku: "KEEP", cost: 61 });
    await page.goto("/products");
    await expect(link(page, "Add product")).toHaveCount(0);
    await page.goto("/products/new");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.locator('input[name="sku"]')).toHaveCount(0);
    // Editing other things still works, and the cost stays as it was.
    await page.goto(`/products/${id}`);
    await page.locator('input[name="nameTh"]').fill("ชื่ออื่น");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await sql<{ cost_price: number }>("select cost_price from products"))[0].cost_price).toBe(61);
  });

  test("the cost never appears in the list, the search suggestions, or for Staff", async ({ page }) => {
    await loginAs(page, "staff");
    await addProduct({ sku: "RICE", nameTh: "ข้าว", cost: 98765 });
    await page.goto("/products");
    const body = await page.content();
    expect(body).not.toContain("98765");
    const suggestions = await page.evaluate(async () => JSON.stringify(await (await fetch("/api/products/suggest?q=rice")).json()));
    expect(suggestions).toContain("RICE");
    expect(suggestions).not.toMatch(/cost|98765/i);
  });
});

test.describe("permissions", () => {
  test("Staff can look at products but can't add, edit or manage them", async ({ page }) => {
    await loginAs(page, "staff");
    const id = await addProduct({ sku: "RICE" });
    await page.goto("/products");
    await expect(page.getByRole("row", { name: /RICE/ })).toBeVisible();
    await expect(link(page, "Add product")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Edit/ })).toHaveCount(0);
    for (const path of [`/products/${id}`, "/products/new", "/categories", `/products/${id}/stock`]) {
      await page.goto(path);
      if (path.endsWith("/stock")) {
        await expect(page.locator('input[name="quantity"]')).toHaveCount(0); // history is visible, the form is not
      } else {
        await expect(page.getByText(/don't have access to this page/i)).toBeVisible();
      }
    }
  });

  test("an unknown or malformed product id is a not-found page", async ({ page }) => {
    await loginAs(page, "admin");
    for (const path of ["/products/00000000-0000-4000-8000-000000000000", "/products/not-a-uuid"]) {
      await page.goto(path);
      await expect(page.locator("body"), path).toContainText(/could not be found/i);
    }
  });
});

test.describe("finding products", () => {
  test("typing in the search box suggests products and choosing one opens it", async ({ page }) => {
    await loginAs(page, "admin");
    await addProduct({ sku: "RICE-1", nameTh: "ข้าวหอมมะลิ", nameJa: "ジャスミン米" });
    await addProduct({ sku: "NOODLE", nameTh: "เส้นเล็ก", nameJa: "センレック" });
    await page.goto("/products");
    await page.locator('input[name="q"]').fill("ข้าว");
    const suggestions = page.getByRole("listbox").getByRole("option");
    const option = suggestions.first();
    await expect(option).toContainText("RICE-1");
    await expect(suggestions).toHaveCount(1);
    await option.click();
    await expect(page).toHaveURL(/\/products\/[0-9a-f-]{36}$/);
  });

  test("filters by category, status and stock level", async ({ page }) => {
    await loginAs(page, "admin");
    const drinks = await addCategory("เครื่องดื่ม", "飲料");
    await addProduct({ sku: "D-1", categoryId: drinks, stock: 50, threshold: 5 });
    await addProduct({ sku: "OUT-1", stock: 0, threshold: 5 });
    await addProduct({ sku: "LOW-1", stock: 3, threshold: 5 });
    await addProduct({ sku: "OFF-1", active: false, stock: 0, threshold: 5 });
    const skus = async () => (await page.locator("tbody tr:visible td:nth-child(2)").allInnerTexts()).map((t) => t.trim());
    const filter = async (field: string, value: string) => {
      await page.goto("/products");
      await page.locator(`select[name="${field}"]`).selectOption(value);
      await button(page, "Filter").click();
    };
    await filter("stock", "refill");
    await expect.poll(skus).toEqual(["LOW-1", "OUT-1"]);
    await filter("stock", "low");
    await expect.poll(skus).toEqual(["LOW-1"]);
    await filter("status", "inactive");
    await expect.poll(skus).toEqual(["OFF-1"]);
    await filter("category", drinks);
    await expect.poll(skus).toEqual(["D-1"]);
  });
});

test.describe("product photos", () => {
  test("uploads a photo, shows it in the list, and opens it larger on click", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await fillProduct(page, {});
    await page.locator('input[type="file"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: PNG });
    await expect(page.locator("img").first()).toBeVisible();
    await save(page);
    await expect(page).toHaveURL(/saved=created/);

    const [product] = await sql<{ image_path: string }>("select image_path from products");
    expect(product.image_path).toMatch(/^products\/[0-9a-f-]+\.(webp|jpg)$/);

    const thumbnail = page.locator("tbody tr").first().locator("button img");
    await expect(thumbnail).toBeVisible();
    await page.locator("tbody tr").first().getByRole("button", { name: /View photo/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});

test("a phone-sized screen shows the product list @mobile", async ({ page }) => {
  await loginAs(page, "admin");
  await addProduct({ sku: "RICE" });
  await page.goto("/products");
  await expect(page.getByRole("row", { name: /RICE/ })).toBeVisible();
});

test("signing in is required for the product pages @mobile", async ({ page }) => {
  await page.goto("/products");
  await expect(page).toHaveURL(/\/login/);
  await addUser({ email: "a@x.test", role: "admin" });
  await login(page, "a@x.test");
});

test.describe("products sold by weight", () => {
  test("the 'How it is sold' block sits under the price, and the price and quantity labels follow the switch", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    const block = page.locator("[data-testid=sell-by]:visible");
    await expect(block).toBeVisible();
    await expect(block).toContainText("How it is sold");
    await expect(block).toContainText("Sold by piece");
    await expect(block).toContainText("the price above is per piece");
    await expect(page.getByLabel(/Standard price, tax included/)).toBeVisible();
    await expect(page.getByLabel(/Opening quantity/)).toBeVisible();
    await expect(page.getByLabel(/per kg/)).toHaveCount(0);

    await block.getByRole("switch").click();
    await expect(block).toContainText("Sold by weight");
    await expect(block).toContainText("the price above is per kg");
    await expect(page.getByLabel(/Price per kg, tax included/)).toBeVisible();
    await expect(page.getByLabel(/Opening quantity, kg/)).toBeVisible();

    await block.getByRole("switch").click();
    await expect(page.getByLabel(/Standard price, tax included/)).toBeVisible();
  });

  test("the product list marks weighed products with /kg and kg, and the edit form opens already switched on", async ({ page }) => {
    const id = await addProduct({ sku: "VEG-1", price: 200, stock: 12.5, soldByWeight: true });
    await addProduct({ sku: "BAG-1", price: 110, stock: 4 });
    await loginAs(page, "admin");
    await page.goto("/products");
    await expect(page.getByRole("row", { name: /VEG-1/ })).toContainText("¥200/kg");
    await expect(page.getByRole("row", { name: /VEG-1/ })).toContainText("12.5kg");
    await expect(page.getByRole("row", { name: /BAG-1/ }).getByTestId("per-kg")).toHaveCount(0);

    await page.goto(`/products/${id}`);
    const block = page.locator("[data-testid=sell-by]:visible");
    await expect(block.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByLabel(/Price per kg, tax included/)).toHaveValue("200");
  });

  test("a staff member without permission to edit products never sees the form, so can't change how a product is sold", async ({ page }) => {
    const id = await addProduct({ sku: "VEG-2", soldByWeight: true, stock: 1 });
    await loginAs(page, "staff");
    await page.goto(`/products/${id}`);
    await expect(page.locator("[data-testid=sell-by]")).toHaveCount(0);
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์|don't have access/i).first()).toBeVisible();
  });

  test("the switch makes a product weighed; its opening quantity may have decimals", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await fillProduct(page, { sku: "KG-9", nameTh: "มะละกอ", nameJa: "パパイヤ", price: "1200", quantity: "12.5" });
    await page.getByRole("switch", { name: /Sold by piece/ }).click();
    await expect(page.getByRole("switch", { name: /Sold by weight/ })).toHaveAttribute("aria-checked", "true");
    await save(page);
    await expect(page).toHaveURL(/saved=created/);

    const [product] = await sql<{ sold_by_weight: boolean; stock_quantity: number }>("select sold_by_weight, stock_quantity from products");
    expect(product).toEqual({ sold_by_weight: true, stock_quantity: 12.5 });
    await expect(page.getByRole("row", { name: /KG-9/ })).toContainText("12.5");
  });

  test("a decimal opening quantity on a product sold by piece is refused, and what was typed is kept", async ({ page }) => {
    await loginAs(page, "admin");
    await openNewProduct(page);
    await fillProduct(page, { sku: "PC-9", quantity: "2.5" });
    await save(page);
    await expect(page.getByText(/isn't sold by weight/)).toBeVisible();
    await expect(page.locator('input[name="quantity"]:visible')).toHaveValue("2.5");
    expect(await sql("select 1 from products")).toHaveLength(0);
  });

  test("can't go back to 'by piece' while the stock has decimals", async ({ page }) => {
    const id = await addProduct({ sku: "KG-2", stock: 1.5, soldByWeight: true });
    await loginAs(page, "admin");
    await page.goto(`/products/${id}`);
    const toggle = page.getByRole("switch", { name: /Sold by weight/ });
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await button(page, "Save").click();
    await expect(page.getByText(/Can't turn off sold by weight/)).toBeVisible();
    await expect(page.getByRole("switch", { name: /Sold by piece/ })).toHaveAttribute("aria-checked", "false");
    expect((await sql<{ sold_by_weight: boolean }>("select sold_by_weight from products"))[0].sold_by_weight).toBe(true);
  });
});
