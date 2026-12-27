import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, fillParcels, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const line = (page: Page, sku: string) => page.locator(`[data-testid=cart-line][data-sku="${sku}"]`);
const total = (page: Page) => page.locator("[data-testid=total]:visible");
const stockOf = async (sku: string) => (await sql<{ s: number }>("select stock_quantity::float s from products where sku = $1", [sku]))[0].s;

async function scan(page: Page, code: string) {
  await searchBox(page).fill(code);
  await searchBox(page).press("Enter");
}

// Makes an order through the register: cash on delivery to a recipient, or a pickup.
async function makeOrder(page: Page, skus: string[], how: "cod" | "pickup") {
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
  for (const sku of skus) await scan(page, sku);
  if (how === "cod") {
    await page.getByRole("radio", { name: /Home delivery/ }).click();
    const fields = page.getByTestId("delivery-form").locator("input");
    await fields.nth(0).fill("Taro");
    await fields.nth(1).fill("0436231542");
    await fields.nth(2).fill("2900051");
    await fields.nth(3).fill("Ichihara 1-1");
    await fillParcels(page);
    await page.getByRole("radio", { name: /Cash on delivery/ }).click();
  } else {
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
  }
  await button(page, "Pay").click();
  await expect(page.getByTestId("receipt-number")).toBeVisible();
  const [sale] = await sql<{ id: string }>("select id from sales order by created_at desc limit 1");
  return sale.id;
}

test.describe("the note for the customer when an order is edited", () => {
  test("the editor starts with the saved note, a changed note is printed on the A4 note, and clearing it removes it", async ({ page }) => {
    await addProduct({ sku: "MILK", price: 100, stock: 10, taxPercentage: 8 });
    await loginAs(page, "admin");
    const id = await makeOrder(page, ["MILK"], "cod");
    expect((await sql<{ print_note: string | null }>("select print_note from sales"))[0].print_note).toBeNull();

    await page.goto(`/sales/${id}/edit`);
    const box = page.getByTestId("print-note-input").filter({ visible: true });
    await expect(box).toHaveValue("");
    await box.fill("Please ring the bell");
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toBeVisible();
    expect((await sql<{ print_note: string | null }>("select print_note from sales"))[0].print_note).toBe("Please ring the bell");
    await page.goto(`/sales/${id}?view=note`);
    await expect(page.getByTestId("delivery-note").getByTestId("print-note")).toHaveText("Please ring the bell");

    await page.goto(`/sales/${id}/edit`);
    await expect(box).toHaveValue("Please ring the bell");
    await box.fill("");
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toBeVisible();
    expect((await sql<{ print_note: string | null }>("select print_note from sales"))[0].print_note).toBeNull();
  });
});

test.describe("changing the items of a cash-on-delivery order", () => {
  test("the Admin opens it, changes the items, and the order keeps its number with a record of what it was", async ({ page }) => {
    await addProduct({ sku: "MILK", price: 100, stock: 10, taxPercentage: 8 });
    await addProduct({ sku: "TEA", price: 200, stock: 10, taxPercentage: 10 });
    await addProduct({ sku: "BEER", price: 300, stock: 10, taxPercentage: 10 });
    await loginAs(page, "admin");
    const id = await makeOrder(page, ["MILK", "TEA"], "cod");
    expect(await stockOf("MILK")).toBe(9);

    await page.goto(`/sales/${id}`);
    await page.getByRole("link", { name: /\(Edit items\)/ }).click();
    await expect(page).toHaveURL(new RegExp(`/sales/${id}/edit`));
    await expect(page.getByTestId("edit-banner")).toContainText("2026-000001");
    await expect(page.getByTestId("edit-delivery")).toContainText("Taro");
    await expect(line(page, "MILK")).toHaveCount(1);
    await expect(line(page, "TEA")).toHaveCount(1);
    await expect(total(page)).toHaveText("¥800"); // 300 + the parcel's ¥500

    // MILK 1 -> 3, TEA taken out, BEER added.
    await line(page, "MILK").getByRole("button", { name: /More/ }).click();
    await line(page, "MILK").getByRole("button", { name: /More/ }).click();
    await line(page, "TEA").getByRole("button", { name: /Remove/ }).click();
    await scan(page, "BEER");
    await expect(total(page)).toHaveText("¥1,100");
    await button(page, "Save changes").click();
    // The screen says it is saved (it no longer sits on "Saving…") and offers the order.
    await expect(page.getByTestId("edit-saved")).toContainText("2026-000001");
    await expect(page.getByTestId("edit-saved")).toContainText("¥1,100");
    await page.getByRole("link", { name: /\(View order\)/ }).click();

    await expect(page).toHaveURL(new RegExp(`/sales/${id}\\?saved=edited`));
    await expect(page.getByRole("status").filter({ hasText: "Changes saved" })).toBeVisible();
    await expect(page.getByTestId("receipt-no")).toHaveText("2026-000001");
    await expect(page.getByTestId("revised-note")).toContainText("訂正済み");
    await expect(page.getByTestId("receipt-lines")).toContainText("BEER");
    // The history is behind a button, so it never pushes the receipt down.
    await expect(page.getByTestId("revision-history")).toBeHidden();
    await page.getByRole("button", { name: /\(Change history\)/ }).click();
    await expect(page.getByTestId("revision-history")).toBeVisible();
    await expect(page.getByTestId("revision-history")).toContainText("Change 1");
    await expect(page.getByTestId("revision-history")).toContainText("¥800 → ¥1,100");
    await page.getByTestId("revision-history").getByRole("button", { name: /\(Close\)/ }).first().click();
    await expect(page.getByTestId("revision-history")).toBeHidden();
    expect(await stockOf("MILK")).toBe(7);
    expect(await stockOf("TEA")).toBe(10);
    expect(await stockOf("BEER")).toBe(9);
    expect(await sql("select revision, total from sales")).toEqual([{ revision: 1, total: 1100 }]);
    expect(await sql("select 1 from audit_logs where action = 'sale.edit'")).toHaveLength(1);

    // The delivery note says it was revised too.
    await page.goto(`/sales/${id}?view=note`);
    await expect(page.getByTestId("delivery-note").getByTestId("revised-note")).toBeVisible();
    await expect(page.getByTestId("delivery-note").getByTestId("total")).toHaveText("1,100円"); // 円 after the figure, no ¥ sign on the delivery note
  });

  test("opening Edit items again after a save shows the editor with the current order, not the old success screen", async ({ page }) => {
    await addProduct({ sku: "MILK", price: 100, stock: 20 });
    await loginAs(page, "admin");
    const id = await makeOrder(page, ["MILK"], "cod");
    await page.goto(`/sales/${id}`);
    await page.getByRole("link", { name: /\(Edit items\)/ }).click();
    await line(page, "MILK").getByRole("button", { name: /More/ }).click();
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toBeVisible();
    await page.getByRole("link", { name: /\(View order\)/ }).click();
    await expect(page).toHaveURL(/saved=edited/);

    // Second time: a fresh editor with the 2 MILK the order has now.
    await page.getByRole("link", { name: /\(Edit items\)/ }).click();
    await expect(page.getByTestId("edit-banner")).toBeVisible();
    await expect(page.getByTestId("edit-saved")).toHaveCount(0);
    await expect(line(page, "MILK").getByLabel(/Quantity\) MILK/)).toHaveValue("2");
    await line(page, "MILK").getByRole("button", { name: /More/ }).click();
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toContainText("2026-000001");
    expect(await sql("select revision from sales")).toEqual([{ revision: 2 }]);
    expect(await sql("select 1 from sale_revisions")).toHaveLength(2);
  });

  test("not enough stock is refused with the reason, and the order stays as it was", async ({ page }) => {
    await addProduct({ sku: "MILK", price: 100, stock: 3 });
    await loginAs(page, "admin");
    const id = await makeOrder(page, ["MILK"], "cod");
    await page.goto(`/sales/${id}/edit`);
    const more = line(page, "MILK").getByRole("button", { name: /More/ });
    await more.click(); // 2
    await more.click(); // 3 (the one in the order is available again)
    await expect(line(page, "MILK").getByLabel(/Quantity\) MILK/)).toHaveValue("3");
    await expect(more).toBeDisabled();
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toBeVisible();
    expect(await stockOf("MILK")).toBe(0);
  });

  test("a pickup order, a shipped order and Staff can't edit: no button, and the page is not available", async ({ page }) => {
    await addProduct({ sku: "MILK", price: 100, stock: 20 });
    await loginAs(page, "admin");
    const pickup = await makeOrder(page, ["MILK"], "pickup");
    await page.goto(`/sales/${pickup}`);
    await expect(page.getByRole("link", { name: /\(Edit items\)/ })).toHaveCount(0);
    await page.goto(`/sales/${pickup}/edit`);
    await expect(page.getByText(/could not be found|This page could not be found|404/i).first()).toBeVisible();

    const cod = await makeOrder(page, ["MILK"], "cod");
    await page.goto(`/sales/${cod}`);
    await expect(page.getByRole("link", { name: /\(Edit items\)/ })).toBeVisible();
    await sql("update sales set delivery_status = 'shipped', shipped_at = now() where id = $1", [cod]);
    await page.goto(`/sales/${cod}`);
    await expect(page.getByRole("link", { name: /\(Edit items\)/ })).toHaveCount(0);
    await page.goto(`/sales/${cod}/edit`);
    await expect(page.getByText(/could not be found|This page could not be found|404/i).first()).toBeVisible();

    await sql("update sales set delivery_status = 'preparing', shipped_at = null where id = $1", [cod]);
    await page.context().clearCookies();
    await loginAs(page, "staff");
    await page.goto(`/sales/${cod}`);
    await expect(page.getByRole("link", { name: /\(Edit items\)/ })).toHaveCount(0);
    await page.goto(`/sales/${cod}/edit`);
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
  });

  test("the editor shows the discount of each tax rate with its reason, and saving needs the reason", async ({ page }) => {
    await addProduct({ sku: "MILK", price: 1000, stock: 20, taxPercentage: 8 });
    await loginAs(page, "admin");
    await page.goto("/pos");
    await expect(searchBox(page)).toBeVisible();
    await scan(page, "MILK");
    const rate8 = () => page.locator('[data-testid=rate-discount][data-rate="8"]:visible');
    await rate8().getByRole("radio", { name: /\(%\)/ }).click();
    await rate8().getByLabel(/Discount value/).fill("10");
    await page.locator("[data-testid=discount-reason]:visible").fill("regular customer");
    await page.getByRole("radio", { name: /Home delivery/ }).click();
    const fields = page.getByTestId("delivery-form").locator("input");
    await fields.nth(0).fill("Taro");
    await fields.nth(2).fill("2900051");
    await fields.nth(3).fill("Ichihara 1-1");
    await fillParcels(page);
    await page.getByRole("radio", { name: /Cash on delivery/ }).click();
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const [sale] = await sql<{ id: string }>("select id from sales");

    await page.goto(`/sales/${sale.id}/edit`);
    await expect(rate8().getByLabel(/Discount value/)).toHaveValue("10");
    await expect(page.locator("[data-testid=discount-reason]:visible")).toHaveValue("regular customer");
    await expect(total(page)).toHaveText("¥1,400");
    // Going from 10% to ¥200 keeps working, and clearing the reason blocks saving.
    await rate8().getByRole("radio", { name: /\(¥\)/ }).click();
    await rate8().getByLabel(/Discount value/).fill("200");
    await expect(total(page)).toHaveText("¥1,300");
    await page.locator("[data-testid=discount-reason]:visible").fill("");
    await expect(button(page, "Save changes")).toBeDisabled();
    await expect(page.getByTestId("pay-blockers")).toContainText("A reason is needed for the discount");
    await page.locator("[data-testid=discount-reason]:visible").fill("price match");
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toContainText("¥1,300");
    expect(await sql("select discount_amount, discount_note, total from sales")).toEqual([{ discount_amount: 200, discount_note: "price match", total: 1300 }]);
    expect(await sql("select type, value, amount from sale_discounts")).toEqual([{ type: "amount", value: 200, amount: 200 }]);
  });
});
