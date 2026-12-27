import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const total = (page: Page) => page.getByTestId("total");
const freeButton = (page: Page, sku: string) => page.getByRole("button", { name: new RegExp(`Free\\) ${sku}$`) });
const stockOf = async (sku: string) => (await sql<{ s: number }>("select stock_quantity::float s from products where sku = $1", [sku]))[0].s;

async function scan(page: Page, code: string) {
  await searchBox(page).fill(code);
  await searchBox(page).press("Enter");
}
async function openPos(page: Page) {
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
}

test.describe("giving items away free (¥0) at the register", () => {
  test("mark one line free: it costs ¥0, a reason is asked for, the stock still goes down, and the receipt says so", async ({ page }) => {
    await addProduct({ sku: "MILK", price: 108, stock: 10 });
    await addProduct({ sku: "GIFT", price: 500, stock: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "MILK");
    await scan(page, "GIFT");
    await expect(total(page)).toHaveText("¥608");
    await expect(page.getByTestId("free-panel")).toHaveCount(0);

    await freeButton(page, "GIFT").click();
    await expect(total(page)).toHaveText("¥108");
    await expect(page.locator("[data-testid=cart-line][data-sku=GIFT]").getByTestId("free-tag")).toBeVisible();
    await expect(page.getByTestId("free-panel").getByLabel(/Reason/)).toHaveValue("gift");

    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    // Whatever the reason, a note has to be typed.
    await expect(button(page, "Pay")).toBeDisabled();
    await expect(page.getByTestId("pay-blockers")).toContainText("A reason is needed for the free items");
    await page.getByTestId("free-note-input").fill("for a regular customer");
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("GIFT")).toBe(9);
    expect(await sql("select sku, unit_price, price_source from sale_items order by position")).toEqual([
      { sku: "MILK", unit_price: 108, price_source: "standard" },
      { sku: "GIFT", unit_price: 0, price_source: "free" },
    ]);
    expect(await sql("select free_reason, free_note from sales")).toEqual([{ free_reason: "gift", free_note: "for a regular customer" }]);
    expect(await sql("select 1 from audit_logs where action = 'sale.free'")).toHaveLength(1);

    const [sale] = await sql<{ id: string }>("select id from sales");
    await page.goto(`/sales/${sale.id}`);
    await expect(page.getByTestId("receipt-lines")).toContainText("無償");
    await expect(page.getByTestId("free-note")).toContainText("景品・ギフト");
    // The note is for the staff: behind the Reasons button on screen (it never pushes the paper down), not on the paper.
    await expect(page.getByTestId("free-note-screen")).toBeHidden();
    await page.getByTestId("notes-button").click();
    await expect(page.getByTestId("free-note-screen")).toBeVisible();
    await expect(page.getByTestId("free-note-screen")).toContainText("for a regular customer");
    await page.getByTestId("notes-dialog").getByRole("button", { name: /\(Close\)/ }).first().click();
    await expect(page.getByTestId("notes-dialog")).toBeHidden();
    await expect(page.getByTestId("receipt")).not.toContainText("for a regular customer");
  });

  test("a whole order can be free: ¥0 to pay, and no cash has to be typed", async ({ page }) => {
    await addProduct({ sku: "GIFT", price: 500, stock: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "GIFT");
    await expect(button(page, "Pay")).toBeDisabled();
    await freeButton(page, "GIFT").click();
    await expect(total(page)).toHaveText("¥0");
    await expect(button(page, "Pay")).toBeDisabled(); // a free sale needs its note
    await page.getByTestId("free-note-input").fill("tasting");
    await expect(button(page, "Pay")).toBeEnabled();
    await button(page, "Pay").click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await sql("select total, cash_received from sales")).toEqual([{ total: 0, cash_received: 0 }]);
    expect(await stockOf("GIFT")).toBe(9);
  });

  test("every reason needs a note before Pay is possible, and turning the line back to paid removes the panel", async ({ page }) => {
    await addProduct({ sku: "GIFT", price: 500, stock: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "GIFT");
    await freeButton(page, "GIFT").click();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    for (const reason of ["gift", "manufacturer", "other"]) {
      await page.getByTestId("free-panel").getByLabel(/Reason/).selectOption(reason);
      await expect(button(page, "Pay"), reason).toBeDisabled();
      await expect(page.getByTestId("pay-blockers")).toContainText("A reason is needed");
    }
    await page.getByTestId("free-note-input").fill("for the neighbour");
    await expect(button(page, "Pay")).toBeEnabled();
    await page.getByTestId("free-note-input").fill("   ");
    await expect(button(page, "Pay")).toBeDisabled();
    await page.getByTestId("free-note-input").fill("for the neighbour");

    await freeButton(page, "GIFT").click();
    await expect(page.getByTestId("free-panel")).toHaveCount(0);
    await expect(total(page)).toHaveText("¥500");
  });

  test("someone without the permission has no Free button", async ({ page }) => {
    await sql("delete from role_permissions where permission_id = (select id from permissions where code = 'sale.free') and role_id = (select id from roles where code = 'staff')");
    await addProduct({ sku: "GIFT", price: 500, stock: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "GIFT");
    await expect(page.locator("[data-testid=cart-line]")).toHaveCount(1);
    await expect(freeButton(page, "GIFT")).toHaveCount(0);
  });
});
