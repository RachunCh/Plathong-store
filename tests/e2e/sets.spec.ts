import { expect, test, type Page } from "@playwright/test";
import { addProduct, addSet, button, expectMessage, fillParcels, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

// Next keeps the page that was left hidden in the DOM, so only visible fields are used.
const field = (page: Page, label: RegExp) => page.getByLabel(label).filter({ visible: true });
const productSearch = (page: Page) => page.getByRole("combobox", { name: /Search a product/ });
const registerSearch = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const setRows = (page: Page) => page.locator("[data-testid=set-items]:visible tbody tr");
const stockOf = async (sku: string) => (await sql<{ s: number }>("select stock_quantity::float s from products where sku = $1", [sku]))[0].s;

async function pick(page: Page, query: string) {
  await productSearch(page).fill(query);
  await page.getByRole("listbox").getByRole("option").first().click();
}

// Noodles ¥300 (10%), eggs ¥100 (8%); the Soup set holds 1 noodles at ¥250 and 2 eggs at ¥80.
async function shop() {
  const noodles = await addProduct({ sku: "NOOD", nameTh: "บะหมี่", nameJa: "麺", price: 300, stock: 20, taxPercentage: 10 });
  const eggs = await addProduct({ sku: "EGG", nameTh: "ไข่", nameJa: "卵", price: 100, stock: 50, taxPercentage: 8 });
  const soup = await addSet({ nameTh: "ชุดซุป", nameJa: "スープセット", items: [{ productId: noodles, quantity: 1, price: 250 }, { productId: eggs, quantity: 2, price: 80 }] });
  return { noodles, eggs, soup };
}

test.describe("the Product Sets screen", () => {
  test("an Admin creates a set from the menu: quantity starts at 1, the price at the regular price, the totals follow", async ({ page }) => {
    await addProduct({ sku: "NOOD", nameTh: "บะหมี่", nameJa: "麺", price: 300, stock: 5 });
    await addProduct({ sku: "EGG", nameTh: "ไข่", nameJa: "卵", price: 100, stock: 5 });
    await loginAs(page, "admin");
    await page.getByRole("link", { name: /Product Sets/ }).first().click();
    await expect(page).toHaveURL(/\/sets$/);
    await page.getByRole("link", { name: /Add set/ }).click();

    await expect(button(page, "Add set")).toBeDisabled();
    await expect(page.getByTestId("set-blockers")).toContainText("Both set names are needed");
    await page.locator('input[name="nameTh"]').fill("ชุดซุป");
    await page.locator('input[name="nameJa"]').fill("スープセット");
    await pick(page, "NOOD");
    await pick(page, "EGG");
    await expect(setRows(page)).toHaveCount(2);
    await expect(field(page, /Quantity\) NOOD/)).toHaveValue("1");
    await expect(field(page, /Set price each\) NOOD/)).toHaveValue("300");
    await field(page, /Set price each\) NOOD/).fill("250");
    await field(page, /Quantity\) EGG/).fill("2");
    await field(page, /Set price each\) EGG/).fill("80");
    await expect(page.getByTestId("set-total")).toHaveText("¥410");
    await expect(page.getByTestId("regular-total")).toHaveText("¥500");

    await button(page, "Add set").click();
    await expect(page).toHaveURL(/\/sets\?saved=created/);
    await expect(page.getByTestId("sets-table")).toContainText("ชุดซุป");
    await expect(page.getByTestId("sets-table")).toContainText("¥410");
    expect(await sql("select p.sku, i.quantity, i.price from product_set_items i join products p on p.id = i.product_id order by i.position")).toEqual([
      { sku: "NOOD", quantity: 1, price: 250 }, { sku: "EGG", quantity: 2, price: 80 },
    ]);
    expect(await sql("select action from audit_logs where entity_type = 'product_set'")).toEqual([{ action: "product_set.create" }]);

    // Editing shows what was saved, and a change is saved and can switch the set off.
    await page.getByRole("link", { name: /\(Edit\)/ }).click();
    await expect(field(page, /Set price each\) NOOD/)).toHaveValue("250");
    await expect(field(page, /Quantity\) EGG/)).toHaveValue("2");
    await field(page, /Set price each\) EGG/).fill("70");
    await page.getByRole("switch").filter({ visible: true }).click();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect(await sql("select is_active from product_sets")).toEqual([{ is_active: false }]);
    expect(await sql("select price from product_set_items where quantity = 2")).toEqual([{ price: 70 }]);
  });

  test("a bad price, a product twice, a weighed product and a repeated name are each refused", async ({ page }) => {
    await addProduct({ sku: "NOOD", price: 300, stock: 5 });
    await addProduct({ sku: "MEAT", price: 4000, stock: 5, soldByWeight: true });
    await addSet({ nameTh: "ชุดเดิม", nameJa: "既存", items: [{ productId: (await sql<{ id: string }>("select id from products where sku = 'NOOD'"))[0].id, price: 100 }] });
    await loginAs(page, "admin");
    await page.goto("/sets/new");
    await page.locator('input[name="nameTh"]').fill("ชุดใหม่");
    await page.locator('input[name="nameJa"]').fill("新しい");

    await pick(page, "MEAT");
    await expect(page.getByText(/sold by weight and can't be in a set/)).toBeVisible();
    await expect(setRows(page)).toHaveCount(0);

    await pick(page, "NOOD");
    await pick(page, "NOOD");
    await expect(page.getByText(/is already in the set/)).toBeVisible();
    await expect(setRows(page)).toHaveCount(1);

    await field(page, /Set price each\) NOOD/).fill("0");
    await expect(page.getByText(/Whole yen above ¥0/)).toBeVisible();
    await expect(button(page, "Add set")).toBeDisabled();
    await field(page, /Set price each\) NOOD/).fill("90");
    await field(page, /Quantity\) NOOD/).fill("100");
    await expect(page.getByText(/Whole number from 1 to 99/)).toBeVisible();
    await field(page, /Quantity\) NOOD/).fill("1");

    await page.locator('input[name="nameJa"]').fill("既存");
    await button(page, "Add set").click();
    await expectMessage(page, "This name already exists");
    expect(await sql("select 1 from product_sets")).toHaveLength(1);
  });

  test("Staff can't open it and don't see it in the menu", async ({ page }) => {
    await loginAs(page, "staff");
    await expect(page.getByRole("link", { name: /Product Sets/ })).toHaveCount(0);
    await page.goto("/sets");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
    await page.goto("/sets/new");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
  });
});

test.describe("selling a set at the register", () => {
  test("staff type the set's name, add it twice, pay, and the receipt and delivery note show the set", async ({ page }) => {
    await shop();
    await loginAs(page, "staff");
    await page.goto("/pos");
    await registerSearch(page).fill("スープ");
    const option = page.getByRole("listbox").getByRole("option", { name: /ชุดซุป/ });
    await expect(option).toContainText("¥410");
    await expect(option).toContainText("บะหมี่ × 1 + ไข่ × 2");
    await option.click();

    const cartSet = page.getByTestId("cart-set");
    await expect(cartSet).toHaveCount(1);
    await expect(cartSet.getByTestId("set-item")).toHaveCount(2);
    await expect(cartSet).toContainText("¥250");
    await expect(page.locator("[data-testid=total]:visible")).toHaveText("¥410");

    // Picking the same set again makes it 2 sets (one entry, not two).
    await registerSearch(page).fill("スープ");
    await page.getByRole("listbox").getByRole("option", { name: /ชุดซุป/ }).click();
    await expect(cartSet).toHaveCount(1);
    await expect(cartSet.getByRole("textbox", { name: /Quantity/ })).toHaveValue("2");
    await expect(page.locator("[data-testid=total]:visible")).toHaveText("¥820");
    await expect(cartSet.getByTestId("set-total")).toHaveText("¥820");

    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("NOOD")).toBe(18);
    expect(await stockOf("EGG")).toBe(46);
    expect(await sql("select sku, quantity::float q, unit_price, set_count from sale_items order by position")).toEqual([
      { sku: "NOOD", q: 2, unit_price: 250, set_count: 2 }, { sku: "EGG", q: 4, unit_price: 80, set_count: 2 },
    ]);
    const [log] = await sql<{ after_data: { sets: string } }>("select after_data from audit_logs where action = 'sale.create'");
    expect(log.after_data.sets).toBe("スープセット×2");

    const [sale] = await sql<{ id: string }>("select id from sales");
    await page.goto(`/sales/${sale.id}`);
    // The products of a set are hidden: one line with the set's name, how many, the price of one set and the total.
    const lines = page.getByTestId("receipt-lines");
    await expect(lines.getByTestId("set-title")).toContainText("スープセット × 2");
    await expect(lines.getByTestId("set-line")).toHaveCount(1);
    await expect(lines.getByTestId("set-line")).toContainText("2 × ¥410"); // 250 + 2 x 80 for one set
    await expect(lines.getByTestId("set-line")).toContainText("¥820");
    await expect(lines.getByTestId("line-no")).toHaveText(["1."]);
    await expect(lines).not.toContainText("麺");
    await expect(lines).not.toContainText("卵");
    await page.goto(`/sales/${sale.id}/cancel`);
    await page.locator('textarea[name="reason"], input[name="reason"]').fill("test");
    await button(page, "Cancel this sale").click();
    await expect.poll(() => stockOf("NOOD")).toBe(20);
    expect(await stockOf("EGG")).toBe(50);
  });

  test("typing set, เซ็ต, เซ็ท or セット lists every set that is on", async ({ page }) => {
    const { eggs } = await shop();
    await addSet({ nameTh: "ชุดไข่", nameJa: "卵セット", items: [{ productId: eggs, price: 90 }] });
    await addSet({ nameTh: "ชุดปิด", nameJa: "終了セット", active: false, items: [{ productId: eggs, price: 50 }] });
    await loginAs(page, "staff");
    await page.goto("/pos");
    for (const word of ["set", "เซ็ต", "เซ็ท", "セット"]) {
      await registerSearch(page).fill(word);
      await expect(page.getByTestId("set-suggestion"), word).toHaveCount(2);
      await expect(page.getByRole("listbox")).toContainText("ชุดซุป");
      await expect(page.getByRole("listbox")).toContainText("ชุดไข่");
      await expect(page.getByRole("listbox")).not.toContainText("ชุดปิด");
    }
    await page.getByRole("listbox").getByRole("option", { name: /ชุดไข่/ }).click();
    await expect(page.getByTestId("cart-set")).toHaveCount(1);
  });

  test("a set that is switched off isn't found, one without stock says so, and the + button stops at the stock", async ({ page }) => {
    const { soup } = await shop();
    await addSet({ nameTh: "ชุดปิด", nameJa: "終了セット", active: false, items: [{ productId: (await sql<{ id: string }>("select id from products where sku = 'EGG'"))[0].id, price: 50 }] });
    await sql("update products set stock_quantity = 2 where sku = 'NOOD'");
    await loginAs(page, "staff");
    await page.goto("/pos");

    await registerSearch(page).fill("終了");
    await expect(page.getByRole("listbox")).toContainText("No products found");

    await registerSearch(page).fill("スープ");
    await page.getByRole("listbox").getByRole("option", { name: /ชุดซุป/ }).click();
    const cartSet = page.getByTestId("cart-set");
    await cartSet.getByRole("button", { name: /More/ }).click();
    await expect(cartSet.getByRole("textbox", { name: /Quantity/ })).toHaveValue("2");
    await expect(cartSet.getByRole("button", { name: /More/ })).toBeDisabled();

    // Stock taken away behind the register's back is caught when the cart is priced again, and Pay stays off.
    await sql("update products set stock_quantity = 1 where sku = 'NOOD'");
    await cartSet.getByRole("textbox", { name: /Quantity/ }).fill("1");
    await cartSet.getByRole("textbox", { name: /Quantity/ }).fill("2");
    await expect(page.getByRole("alert").filter({ hasText: /Not enough stock for this set/ })).toBeVisible();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(button(page, "Pay")).toBeDisabled();

    // A set switched off meanwhile is refused too.
    await sql("update products set stock_quantity = 20 where sku = 'NOOD'");
    await sql("update product_sets set is_active = false where id = $1", [soup]);
    await cartSet.getByRole("textbox", { name: /Quantity/ }).fill("1");
    await expect(page.getByRole("alert").filter({ hasText: /no longer for sale/ })).toBeVisible();
    await expect(button(page, "Pay")).toBeDisabled();
  });

  test("an Admin changes the sets of a cash-on-delivery order and the stock follows", async ({ page }) => {
    await shop();
    await loginAs(page, "admin");
    await page.goto("/pos");
    await registerSearch(page).fill("スープ");
    await page.getByRole("listbox").getByRole("option", { name: /ชุดซุป/ }).click();
    await page.getByRole("radio", { name: /Home delivery/ }).click();
    const fields = page.getByTestId("delivery-form").locator("input");
    await fields.nth(0).fill("Taro");
    await fields.nth(1).fill("");
    await fields.nth(2).fill("2900051");
    await fields.nth(3).fill("Ichihara 1-1");
    await fillParcels(page);
    await page.getByRole("radio", { name: /Cash on delivery/ }).click();
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("NOOD")).toBe(19);

    const [sale] = await sql<{ id: string }>("select id from sales");
    await page.goto(`/sales/${sale.id}`);
    await page.getByRole("link", { name: /\(Edit items\)/ }).click();
    const cartSet = page.getByTestId("cart-set");
    await expect(cartSet).toHaveCount(1);
    await expect(cartSet.getByRole("textbox", { name: /Quantity/ })).toHaveValue("1");
    await cartSet.getByRole("button", { name: /More/ }).click();
    await expect(page.locator("[data-testid=total]:visible")).toHaveText("¥1,320"); // 820 + the parcel's ¥500
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toContainText("¥1,320");
    expect(await stockOf("NOOD")).toBe(18);
    expect(await stockOf("EGG")).toBe(46);
    expect(await sql("select sku, quantity::float q, set_count from sale_items order by position")).toEqual([
      { sku: "NOOD", q: 2, set_count: 2 }, { sku: "EGG", q: 4, set_count: 2 },
    ]);

    await page.goto(`/sales/${sale.id}?view=note`);
    const lines = page.getByTestId("note-lines");
    await expect(lines.getByTestId("set-title")).toContainText("スープセット × 2");
    await expect(lines.getByTestId("set-line")).toContainText("410");
    await expect(lines.getByTestId("set-line")).toContainText("820");
    await expect(lines).not.toContainText("麺");
    await expect(lines).not.toContainText("卵");
  });
});
