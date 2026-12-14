import { expect, test, type Page } from "@playwright/test";
import { addGroup, addPack, addProduct, button, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const cartLines = (page: Page) => page.locator("[data-testid=cart-line]");
const packLine = (page: Page) => cartLines(page).filter({ has: page.getByTestId("pack-tag") });
const looseLine = (page: Page) => cartLines(page).filter({ hasNot: page.getByTestId("pack-tag") });
const total = (page: Page) => page.getByTestId("total");
const stockOf = async (sku: string) => (await sql<{ s: number }>("select stock_quantity::float s from products where sku = $1", [sku]))[0].s;

async function openPos(page: Page) {
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
}
async function scan(page: Page, code: string) {
  await searchBox(page).fill(code);
  await searchBox(page).press("Enter");
}
// The search popup lists a product, and right after it its pack.
async function choose(page: Page, query: string, which: "product" | "pack") {
  await searchBox(page).fill(query);
  const options = page.getByRole("listbox").getByRole("option");
  await expect(options).toHaveCount(2);
  await (which === "pack" ? options.nth(1) : options.nth(0)).click();
}

test.describe("setting a pack on the product form", () => {
  test("pick the pack name from the list, save, and see it again when editing", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/products/new");
    await expect(page.locator('input[name="sku"]')).not.toHaveValue("");
    await page.locator('input[name="nameTh"]').fill("ลูกชิ้น");
    await page.locator('input[name="nameJa"]').fill("肉団子");
    await page.locator('input[name="standardPrice"]').fill("4000");
    await page.locator('input[name="costPrice"]').fill("2500");
    await page.locator("[data-testid=sell-by]:visible").getByRole("switch").click(); // by weight

    const pack = page.getByTestId("pack-section");
    await expect(pack.getByLabel(/Contents, kg/)).toBeVisible();
    await pack.getByLabel(/Pack name/).selectOption({ label: "ถุง" });
    await pack.getByLabel(/Contents, kg/).fill("0.25");
    await pack.getByLabel(/Pack price/).fill("1200");
    await button(page, "Add product").click();
    await expect(page).toHaveURL(/saved=created/);

    expect(await sql("select n.name_th, k.contents::float c, k.price from product_packs k join pack_names n on n.id = k.pack_name_id")).toEqual([
      { name_th: "ถุง", c: 0.25, price: 1200 },
    ]);
    await page.getByRole("link", { name: /\(Edit\)/ }).first().click();
    const edit = page.locator("[data-testid=pack-section]:visible");
    await expect(edit.getByLabel(/Contents, kg/)).toHaveValue("0.25");
    await expect(edit.getByLabel(/Pack price/)).toHaveValue("1200");

    // Emptying the name, contents and price removes the pack.
    await edit.getByLabel(/Pack name/).selectOption({ label: "— ไม่มีแพ็ค (No pack) —" });
    await edit.getByLabel(/Contents, kg/).fill("");
    await edit.getByLabel(/Pack price/).fill("");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect(await sql("select 1 from product_packs")).toHaveLength(0);
  });

  test("a half-filled or wrong pack is refused with a message on the field, and what was typed stays", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/products/new");
    await expect(page.locator('input[name="sku"]')).not.toHaveValue("");
    await page.locator('input[name="nameTh"]').fill("ถั่ว");
    await page.locator('input[name="nameJa"]').fill("豆");
    await page.locator('input[name="standardPrice"]').fill("350");
    await page.locator('input[name="costPrice"]').fill("200");
    const pack = page.getByTestId("pack-section");

    await pack.getByLabel(/Pack price/).fill("3000");
    await button(page, "Add product").click();
    await expect(pack.getByText("Required").first()).toBeVisible();

    await pack.getByLabel(/Pack name/).selectOption({ label: "กล่อง" });
    await pack.getByLabel(/Contents, pieces/).fill("1");
    await button(page, "Add product").click();
    await expect(pack.getByText(/whole number, 2 or more/)).toBeVisible();
    await expect(pack.getByLabel(/Pack price/)).toHaveValue("3000");
    expect(await sql("select 1 from products")).toHaveLength(0);

    await pack.getByLabel(/Contents, pieces/).fill("10");
    await button(page, "Add product").click();
    await expect(page).toHaveURL(/saved=created/);
  });

  test("a deactivated pack name is not offered for a new pack", async ({ page }) => {
    await sql("update pack_names set is_active = false where name_th = 'ลัง'");
    await loginAs(page, "owner");
    await page.goto("/products/new");
    const names = await page.getByTestId("pack-section").getByLabel(/Pack name/).locator("option").allInnerTexts();
    expect(names).toContain("กล่อง");
    expect(names).not.toContain("ลัง");
  });
});

test.describe("selling a pack at the register", () => {
  test("beans: ¥350 a bag or a box of 10 for ¥3,000, on two lines that share one stock", async ({ page }) => {
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 25, taxPercentage: 8 });
    await addPack({ productId: beans, contents: 10, price: 3000 });
    await loginAs(page, "staff");
    await openPos(page);

    await choose(page, "BEAN", "product");
    await choose(page, "BEAN", "product");
    await choose(page, "BEAN", "pack");
    await expect(cartLines(page)).toHaveCount(2);
    await expect(looseLine(page).getByLabel(/Quantity\) BEAN$/)).toHaveValue("2");
    await expect(packLine(page).getByTestId("pack-tag")).toHaveText("กล่อง (10)");
    await expect(packLine(page)).toContainText("¥3,000");
    await expect(total(page)).toHaveText("¥3,700");

    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("BEAN")).toBe(13);
    expect(await sql("select pack_name_th, quantity::float q, unit_price, line_total from sale_items order by position")).toEqual([
      { pack_name_th: null, q: 2, unit_price: 350, line_total: 700 },
      { pack_name_th: "กล่อง", q: 1, unit_price: 3000, line_total: 3000 },
    ]);
    const [log] = await sql<{ after_data: { packs: string } }>("select after_data from audit_logs where action = 'sale.create'");
    expect(log.after_data.packs).toBe("BEAN:箱×1");

    // The receipt names the pack and what is in it; cancelling puts the 12 bags (a box of 10 and 2 loose) back.
    const [sale] = await sql<{ id: string }>("select id from sales");
    await page.goto(`/sales/${sale.id}`);
    await expect(page.getByTestId("receipt-lines")).toContainText("箱 (10)");
    await expect(page.getByTestId("receipt-lines")).toContainText("¥3,000");
    await page.goto(`/sales/${sale.id}/cancel`);
    await page.locator('textarea[name="reason"], input[name="reason"]').fill("test");
    await button(page, "Cancel this sale").click();
    await expect.poll(() => stockOf("BEAN")).toBe(25);
  });

  test("pieces that make up a whole pack are charged at the pack price by themselves", async ({ page }) => {
    const balls = await addProduct({ sku: "BALL", price: 200, stock: 40, taxPercentage: 8 });
    await addPack({ productId: balls, contents: 5, price: 800, nameTh: "แพ็ค" });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "BALL");
    const qty = looseLine(page).getByLabel(/Quantity\) BALL/);
    await expect(total(page)).toHaveText("¥200");
    await expect(page.getByTestId("bundle-note")).toHaveCount(0);

    await qty.fill("4");
    await expect(total(page)).toHaveText("¥800"); // 4 x 200: not a pack yet
    await expect(page.getByTestId("bundle-note")).toHaveCount(0);
    await qty.fill("6"); // 1 pack (5 for ¥800) + 1 piece
    await expect(total(page)).toHaveText("¥1,000");
    await expect(page.getByTestId("bundle-note")).toContainText("1 × แพ็ค (5) ¥800 + 1 × ¥200");
    await expect(cartLines(page)).toHaveCount(1); // still one line for the cashier

    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("BALL")).toBe(34);
    expect(await sql("select pack_name_th, quantity::float q, unit_price from sale_items order by position")).toEqual([
      { pack_name_th: "แพ็ค", q: 1, unit_price: 800 }, { pack_name_th: null, q: 1, unit_price: 200 },
    ]);
  });

  test("scanning the pack's barcode adds the pack, and scanning again adds one more, up to the stock", async ({ page }) => {
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 25, barcode: "4900000000001" });
    await addPack({ productId: beans, contents: 10, price: 3000, barcode: "4900000000012" });
    await loginAs(page, "staff");
    await openPos(page);

    await scan(page, "4900000000012");
    await expect(cartLines(page)).toHaveCount(1);
    await expect(packLine(page)).toHaveCount(1);
    await scan(page, "4900000000012");
    await expect(packLine(page).getByLabel(/Quantity\) BEAN/)).toHaveValue("2");
    await scan(page, "4900000000012");
    await expect(page.getByRole("status").filter({ hasText: /only 2 left/ })).toBeVisible();
    await expect(packLine(page).getByLabel(/Quantity\) BEAN/)).toHaveValue("2");

    // The product's own barcode still adds the loose bag, as another line.
    await scan(page, "4900000000001");
    await expect(cartLines(page)).toHaveCount(2);
    // 2 boxes + 1 bag = 21 of the 25 in stock: fine; 5 more bags would not be.
    await expect(total(page)).toHaveText("¥6,350");
  });

  test("adding up loose units and packs beyond the stock is blocked with a clear reason", async ({ page }) => {
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 12 });
    await addPack({ productId: beans, contents: 10, price: 3000 });
    await loginAs(page, "staff");
    await openPos(page);
    await choose(page, "BEAN", "pack");
    for (let i = 0; i < 3; i++) await choose(page, "BEAN", "product");
    await expect(looseLine(page).getByLabel(/Quantity\) BEAN$/)).toHaveValue("3");
    await expect(page.getByTestId("pay-blockers")).toBeVisible();
    await expect(cartLines(page).first()).toContainText(/Only \d+ left/);
    await expect(button(page, "Pay")).toBeDisabled();
    await looseLine(page).getByRole("button", { name: /Less/ }).click();
    await expect(looseLine(page).getByLabel(/Quantity\) BEAN$/)).toHaveValue("2");
    await expect(button(page, "Pay")).toBeDisabled(); // 10 + 2 = 12 is fine, but the cash box is empty
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(button(page, "Pay")).toBeEnabled();
  });

  test("a pack that is bigger than what is left is shown as out and can't be added", async ({ page }) => {
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 5 });
    await addPack({ productId: beans, contents: 10, price: 3000 });
    await loginAs(page, "staff");
    await openPos(page);
    await choose(page, "BEAN", "pack");
    await expect(cartLines(page)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: /out of stock/ })).toBeVisible();
  });

  test("meatballs: ¥4,000/kg weighed, or a 250 g bag for ¥1,200 (kg come off the stock)", async ({ page }) => {
    const meat = await addProduct({ sku: "MEAT", price: 4000, stock: 5, soldByWeight: true, taxPercentage: 8 });
    await addPack({ productId: meat, contents: 0.25, price: 1200, nameTh: "ถุง" });
    await loginAs(page, "staff");
    await openPos(page);

    await choose(page, "MEAT", "product");
    await page.keyboard.type("0.435");
    await choose(page, "MEAT", "pack");
    await choose(page, "MEAT", "pack");
    await expect(packLine(page).getByTestId("pack-tag")).toHaveText("ถุง (0.25 kg)");
    await expect(packLine(page).getByLabel(/Quantity\) MEAT/)).toHaveValue("2");
    // 0.435 kg x 4000 = 1740, plus 2 bags x 1200 = 2400.
    await expect(total(page)).toHaveText("¥4,140");

    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("MEAT")).toBe(4.065);
  });

  test("a customer group's special pack price is used", async ({ page }) => {
    const group = await addGroup("Wholesale");
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 25 });
    const pack = await addPack({ productId: beans, contents: 10, price: 3000 });
    await sql("insert into product_pack_group_prices (pack_id, customer_group_id, price) values ($1,$2,2700)", [pack, group]);
    await sql("insert into customers (name, customer_group_id) values ('Shop A', $1)", [group]);
    await loginAs(page, "owner");
    await openPos(page);
    await choose(page, "BEAN", "pack");
    await expect(total(page)).toHaveText("¥3,000");
    await page.getByRole("combobox", { name: /Find a customer/ }).fill("Shop");
    await page.getByRole("listbox").getByRole("option").first().click();
    await expect(total(page)).toHaveText("¥2,700");
  });
});
