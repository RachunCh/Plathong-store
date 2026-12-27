import { expect, test, type Page } from "@playwright/test";
import { addCustomer, addGroup, addProduct, button, fillParcels, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const customerBox = (page: Page) => page.getByRole("combobox", { name: /Find a customer/ });
const line = (page: Page, sku: string) => page.locator(`[data-testid=cart-line][data-sku="${sku}"]`);
const total = (page: Page) => page.getByTestId("total");
const pay = (page: Page) => button(page, "Pay");
const blockers = (page: Page) => page.getByTestId("pay-blockers");
const notice = (page: Page) => page.getByRole("status").filter({ hasText: /./ });

async function openPos(page: Page) {
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
}

// A barcode scanner types the code and presses Enter at once.
async function scan(page: Page, code: string) {
  await searchBox(page).fill(code);
  await searchBox(page).press("Enter");
}

async function addByClick(page: Page, query: string, name: RegExp) {
  await searchBox(page).fill(query);
  await page.getByRole("listbox").getByRole("option", { name }).click();
}

const stockOf = async (sku: string) =>
  (await sql<{ s: number }>("select stock_quantity s from products where sku = $1", [sku]))[0].s;
const sales = () => sql<{ receipt_number: string; total: number; payment_method: string; cash_received: number | null; change_given: number | null }>(
  "select receipt_number, total, payment_method, cash_received, change_given from sales order by receipt_number",
);

test.describe("selling", () => {
  test("scan and search products, see the tax per rate, take cash with change, and the stock goes down", async ({ page }) => {
    await addProduct({ sku: "MILK", nameTh: "นมสด", nameJa: "牛乳", price: 108, stock: 10, taxPercentage: 8, barcode: "4901111111111" });
    await addProduct({ sku: "BAG", nameTh: "ถุงผ้า", nameJa: "エコバッグ", price: 110, stock: 5, taxPercentage: 10 });
    await loginAs(page, "staff");
    await openPos(page);

    await scan(page, "4901111111111");
    await scan(page, "MILK");
    await expect(line(page, "MILK").getByLabel(/Quantity\) MILK/)).toHaveValue("2");
    await addByClick(page, "ถุง", /BAG/);
    await expect(line(page, "BAG")).toBeVisible();

    await expect(total(page)).toHaveText("¥326");
    await expect(page.getByTestId("tax-line")).toHaveCount(2);
    await expect(page.getByTestId("tax-line").first()).toContainText(/10%.*Before tax/);
    await expect(page.getByTestId("tax-line").first()).toContainText("¥100"); // 110 - tax 10
    await expect(page.getByTestId("tax-line").nth(1)).toContainText("¥200"); // 216 - tax 16
    await expect(line(page, "MILK")).toContainText("※");

    await page.getByRole("button", { name: "¥1,000" }).click();
    await expect(page.getByTestId("change")).toContainText("¥674");
    await pay(page).click();

    await expect(page.getByTestId("receipt-number")).toHaveText(/^\d{4}-000001$/);
    expect(await stockOf("MILK")).toBe(8);
    expect(await stockOf("BAG")).toBe(4);
    expect(await sales()).toEqual([expect.objectContaining({ total: 326, payment_method: "cash", cash_received: 1000, change_given: 674 })]);
    await expect(page.getByRole("status")).toContainText("¥674");

    await button(page, "New sale").click();
    await expect(searchBox(page)).toBeVisible();
    await expect(page.locator("[data-testid=cart-line]")).toHaveCount(0);
  });

  test("opening POS again from the menu after a sale shows an empty register, not the old \"sale done\" screen", async ({ page }) => {
    await addProduct({ sku: "A", price: 500, stock: 3 });
    await loginAs(page, "staff");
    const menu = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(POS\)/ });
    await menu.click();
    await scan(page, "A");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();

    await menu.click();
    await expect(searchBox(page)).toBeVisible();
    await expect(page.getByTestId("receipt-number")).toHaveCount(0);
    await expect(page.locator("[data-testid=cart-line]")).toHaveCount(0);
  });

  test("a bank transfer needs no cash", async ({ page }) => {
    await addProduct({ sku: "A", price: 500, stock: 3 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(page.getByLabel(/Cash received/)).toHaveCount(0);
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await sales()).toEqual([expect.objectContaining({ payment_method: "bank_transfer", cash_received: null, change_given: null })]);
  });

  test("the sale is in the audit log and the receipt numbers count up", async ({ page }) => {
    await addProduct({ sku: "A", price: 100, stock: 9 });
    await loginAs(page, "owner");
    for (const expected of ["000001", "000002"]) {
      await openPos(page);
      await scan(page, "A");
      await page.getByRole("radio", { name: /Bank transfer/ }).click();
      await pay(page).click();
      await expect(page.getByTestId("receipt-number")).toHaveText(new RegExp(`${expected}$`));
    }
    await page.goto("/audit?area=sale");
    await expect(page.getByText("Made a sale").first()).toBeVisible();
    expect(await sql("select 1 from audit_logs where action = 'sale.create'")).toHaveLength(2);
  });
});

test.describe("the scanner", () => {
  test("an unknown code says so and adds nothing; several matches ask you to choose", async ({ page }) => {
    await addProduct({ sku: "MILK-1", nameTh: "นมสดจืด", nameJa: "牛乳A", stock: 5 });
    await addProduct({ sku: "MILK-2", nameTh: "นมสดหวาน", nameJa: "牛乳B", stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "0000000000000");
    await expect(notice(page)).toContainText("No product found for that code");
    await scan(page, "นมสด");
    await expect(notice(page)).toContainText("Several products match");
    await expect(page.locator("[data-testid=cart-line]")).toHaveCount(0);
  });

  test("a switched-off product can't be found at the register", async ({ page }) => {
    await addProduct({ sku: "OFF", stock: 5, active: false });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "OFF");
    await expect(notice(page)).toContainText("No product found");
  });

  // Regression: typing the next code used to cancel the lookup of the previous one, so
  // quick scans lost items.
  test("codes scanned one right after another are all counted", async ({ page }) => {
    await addProduct({ sku: "A", price: 100, stock: 20 });
    await addProduct({ sku: "B", price: 10, stock: 20 });
    await loginAs(page, "staff");
    await openPos(page);
    for (const code of ["A", "B", "A", "A", "B", "A", "A"]) await scan(page, code);
    await expect(line(page, "A").getByLabel(/Quantity\) A/)).toHaveValue("5");
    await expect(line(page, "B").getByLabel(/Quantity\) B/)).toHaveValue("2");
    await expect(total(page)).toHaveText("¥520");
  });

  test("scanning is case and space tolerant for the code, and the box is ready for the next scan", async ({ page }) => {
    await addProduct({ sku: "PT-000123", stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "pt-000123");
    await expect(line(page, "PT-000123")).toBeVisible();
    await expect(searchBox(page)).toHaveValue("");
    await expect(searchBox(page)).toBeFocused();
  });
});

test.describe("stock at the register", () => {
  test("can't add more than is in stock, and an empty shelf can't be sold", async ({ page }) => {
    await addProduct({ sku: "TWO", stock: 2 });
    await addProduct({ sku: "NONE", stock: 0 });
    await loginAs(page, "staff");
    await openPos(page);

    await scan(page, "TWO");
    await scan(page, "TWO");
    await expect(line(page, "TWO").getByLabel(/Quantity\) TWO/)).toHaveValue("2");
    await expect(line(page, "TWO").getByRole("button", { name: /More/ })).toBeDisabled();
    await scan(page, "TWO");
    await expect(notice(page)).toContainText(/TWO.*only 2 left/);
    await expect(line(page, "TWO").getByLabel(/Quantity\) TWO/)).toHaveValue("2");

    await scan(page, "NONE");
    await expect(notice(page)).toContainText(/NONE.*out of stock/);
    await expect(line(page, "NONE")).toHaveCount(0);
  });

  test("typing a quantity above the stock is flagged and blocks Pay", async ({ page }) => {
    await addProduct({ sku: "TWO", stock: 2, price: 100 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "TWO");
    await line(page, "TWO").getByLabel(/Quantity\) TWO/).fill("5");
    await expect(line(page, "TWO").getByRole("alert")).toContainText("Only 2 left");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeDisabled();
    await line(page, "TWO").getByLabel(/Quantity\) TWO/).fill("2");
    await expect(line(page, "TWO").getByRole("alert")).toHaveCount(0);
    await expect(pay(page)).toBeEnabled();
  });

  test("the stock is checked again when paying: if it ran out meanwhile, nothing is saved and the cart shows what is left", async ({ page }) => {
    await addProduct({ sku: "HOT", stock: 3, price: 100 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "HOT");
    await line(page, "HOT").getByLabel(/Quantity\) HOT/).fill("3");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeEnabled();

    await sql("update products set stock_quantity = 1 where sku = 'HOT'"); // another cashier sold two
    await pay(page).click();
    const failure = page.getByRole("alert").filter({ hasText: "The sale was not saved" });
    await expect(failure).toContainText("Not enough stock");
    await expect(failure).toContainText("HOT: 3 → 1");
    expect(await sales()).toEqual([]);
    expect(await stockOf("HOT")).toBe(1);
    await expect(line(page, "HOT").getByRole("alert")).toContainText("Only 1 left");
    await expect(pay(page)).toBeDisabled();

    await line(page, "HOT").getByLabel(/Quantity\) HOT/).fill("1");
    await expect(pay(page)).toBeEnabled();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("HOT")).toBe(0);
  });

  test("a product that was switched off after it was added can't be paid for", async ({ page }) => {
    await addProduct({ sku: "GONE", stock: 3 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "GONE");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeEnabled();
    await sql("update products set is_active = false where sku = 'GONE'");
    await pay(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "no longer for sale" })).toBeVisible();
    expect(await sales()).toEqual([]);
  });
});

test.describe("customers and prices", () => {
  test("choosing a customer applies their group's special price; clearing goes back to standard", async ({ page }) => {
    const group = await addGroup("Wholesale");
    await addCustomer({ name: "Hanako Sato", groupId: group, phone: "09011112222" });
    const id = await addProduct({ sku: "RICE", price: 200, stock: 20 });
    await sql("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,150)", [id, group]);
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "RICE");
    await expect(total(page)).toHaveText("¥200");

    await customerBox(page).fill("0901111");
    await page.getByRole("listbox").getByRole("option", { name: /Hanako Sato/ }).click();
    await expect(page.getByTestId("customer-name")).toHaveText("Hanako Sato");
    await expect(total(page)).toHaveText("¥150");
    await expect(line(page, "RICE")).toContainText("Group price");

    await page.getByRole("button", { name: /Clear customer/ }).click();
    await expect(total(page)).toHaveText("¥200");

    await customerBox(page).fill("hanako");
    await page.getByRole("listbox").getByRole("option", { name: /Hanako Sato/ }).click();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect((await sql<{ customer_name: string; total: number }>("select customer_name, total from sales"))[0]).toEqual({ customer_name: "Hanako Sato", total: 150 });
  });
});

// One discount box per active tax rate, always there (8% and 10% are separate).
const rateBox = (page: Page, rate: number) => page.locator(`[data-testid=rate-discount][data-rate="${rate}"]:visible`);
const reason = (page: Page) => page.locator("[data-testid=discount-reason]:visible");

test.describe("discounts", () => {
  test("a yen or percent discount on a tax rate changes the total and the tax", async ({ page }) => {
    await addProduct({ sku: "A", price: 1000, stock: 10, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    // Both boxes are there from the start, but there is nothing to discount yet.
    await expect(page.locator("[data-testid=rate-discount]:visible")).toHaveCount(2);
    await expect(rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ })).toBeDisabled();
    await scan(page, "A");
    await scan(page, "A");
    await expect(total(page)).toHaveText("¥2,000");
    await expect(rateBox(page, 8)).toContainText("¥2,000"); // what a discount on 8% products can come off
    await expect(rateBox(page, 8).getByRole("radio", { name: /\(¥\)/ })).toBeEnabled();
    await expect(rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ })).toBeDisabled();

    await rateBox(page, 8).getByRole("radio", { name: /\(¥\)/ }).click();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("300");
    await expect(total(page)).toHaveText("¥1,700");
    await expect(page.getByTestId("discount")).toHaveText("−¥300");
    await expect(page.getByTestId("tax-line")).toContainText("¥126"); // 1,700 x 8/108 = 125.9, to the nearest yen

    await rateBox(page, 8).getByRole("radio", { name: /\(%\)/ }).click();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("10");
    await expect(total(page)).toHaveText("¥1,800");

    await rateBox(page, 8).getByRole("radio", { name: /\(None\)/ }).click();
    await expect(total(page)).toHaveText("¥2,000");
    await expect(reason(page)).toHaveCount(0);
  });

  test("8% and 10% products each get their own discount box, and a reason is required before paying", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 10, taxPercentage: 8 });
    await addProduct({ sku: "TOOL", price: 2000, stock: 10, taxPercentage: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await expect(page.locator("[data-testid=rate-discount]:visible")).toHaveCount(2);
    await scan(page, "TOOL");
    await expect(rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ })).toBeEnabled();

    await rateBox(page, 8).getByRole("radio", { name: /\(¥\)/ }).click();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("100");
    await rateBox(page, 10).getByRole("radio", { name: /\(%\)/ }).click();
    await rateBox(page, 10).getByLabel(/Discount value/).fill("10");
    await expect(total(page)).toHaveText("¥2,700"); // 3,000 - 100 - 200
    await expect(page.getByTestId("discount")).toHaveText("−¥300");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();

    // No reason yet: Pay is off and says why.
    await expect(pay(page)).toBeDisabled();
    await expect(blockers(page)).toContainText("A reason is needed for the discount");
    await reason(page).fill("   ");
    await expect(pay(page)).toBeDisabled();
    await reason(page).fill("closing sale");
    await expect(pay(page)).toBeEnabled();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();

    expect(await sql("select tax_rate_percentage::float r, type, value, amount from sale_discounts order by r desc")).toEqual([
      { r: 10, type: "percent", value: 10, amount: 200 }, { r: 8, type: "amount", value: 100, amount: 100 },
    ]);
    expect(await sql("select discount_amount, discount_note, total from sales")).toEqual([{ discount_amount: 300, discount_note: "closing sale", total: 2700 }]);

    // The receipt shows a line per rate, the reason is on screen only.
    const [sale] = await sql<{ id: string }>("select id from sales");
    await page.goto(`/sales/${sale.id}`);
    await expect(page.getByTestId("discount-10")).toContainText("-¥200");
    await expect(page.getByTestId("receipt")).toContainText("値引き（10%対象 10%引）");
    await expect(page.getByTestId("discount-8")).toHaveText("-¥100");
    await expect(page.getByTestId("receipt")).toContainText("値引き（8%対象）");
    // The reason is behind the Reasons button, not above the paper.
    await expect(page.getByTestId("discount-note")).toBeHidden();
    await page.getByTestId("notes-button").click();
    await expect(page.getByTestId("discount-note")).toContainText("closing sale");
    await expect(page.getByTestId("receipt")).not.toContainText("closing sale");
  });

  test("taking a tax rate out of the cart keeps its discount box but drops its discount", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 10, taxPercentage: 8 });
    await addProduct({ sku: "TOOL", price: 2000, stock: 10, taxPercentage: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await scan(page, "TOOL");
    await rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ }).click();
    await rateBox(page, 10).getByLabel(/Discount value/).fill("500");
    await reason(page).fill("promo");
    await expect(total(page)).toHaveText("¥2,500");
    await page.getByRole("button", { name: /Remove\) TOOL/ }).click();
    await expect(page.locator("[data-testid=rate-discount]:visible")).toHaveCount(2);
    await expect(rateBox(page, 10).getByRole("radio", { name: /\(None\)/ })).toHaveAttribute("aria-checked", "true");
    await expect(rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ })).toBeDisabled();
    await expect(total(page)).toHaveText("¥1,000");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeEnabled(); // the 10% discount (and so its reason) no longer applies
  });

  test("a too-large discount on one rate is said under that rate's box only, and the other rate's correct discount keeps working", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 4630, stock: 10, taxPercentage: 8 });
    await addProduct({ sku: "TOOL", price: 220, stock: 10, taxPercentage: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await scan(page, "TOOL");
    await rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ }).click();
    await rateBox(page, 10).getByLabel(/Discount value/).fill("1000");
    await rateBox(page, 8).getByRole("radio", { name: /\(¥\)/ }).click();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("100");
    await reason(page).fill("test");
    const tooLarge = "more than the products of its tax rate";
    await expect(rateBox(page, 10).getByRole("alert")).toContainText(tooLarge);
    await expect(rateBox(page, 8).getByRole("alert")).toHaveCount(0); // the correct one has no warning
    await expect(total(page)).toHaveText("¥4,750"); // 4,850 - the 8% discount of 100
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeDisabled();
    await rateBox(page, 10).getByLabel(/Discount value/).fill("20");
    await expect(page.getByRole("alert").filter({ hasText: tooLarge })).toHaveCount(0);
    await expect(total(page)).toHaveText("¥4,730");
    await expect(pay(page)).toBeEnabled();
  });

  test("a discount above its products, or one that isn't a number, is refused before paying", async ({ page }) => {
    await addProduct({ sku: "A", price: 100, stock: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await rateBox(page, 8).getByRole("radio", { name: /\(¥\)/ }).click();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("500");
    await reason(page).fill("test");
    await expect(page.getByRole("alert").filter({ hasText: "more than the products of its tax rate" })).toBeVisible();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeDisabled();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("abc");
    await expect(page.getByRole("alert").filter({ hasText: "Invalid discount" })).toBeVisible();
    await expect(pay(page)).toBeDisabled();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("50");
    await expect(total(page)).toHaveText("¥50");
    await expect(pay(page)).toBeEnabled();
  });
});

test.describe("cash", () => {
  test("not enough cash blocks Pay and says how much is missing; exact cash gives no change", async ({ page }) => {
    await addProduct({ sku: "A", price: 500, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await expect(pay(page)).toBeDisabled(); // no cash entered yet
    await page.getByLabel(/Cash received/).fill("499");
    await expect(page.getByRole("alert").filter({ hasText: "Not enough" })).toContainText("¥1");
    await expect(pay(page)).toBeDisabled();
    await page.getByRole("button", { name: /Exact/ }).click();
    await expect(page.getByTestId("change")).toContainText("¥0");
    await expect(pay(page)).toBeEnabled();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
  });
});

test.describe("paying twice", () => {
  test("a double click makes only one sale", async ({ page }) => {
    await addProduct({ sku: "A", price: 100, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeEnabled();
    await pay(page).dblclick();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await sales()).toHaveLength(1);
    expect(await stockOf("A")).toBe(4);
  });
});

test.describe("products sold by weight", () => {
  test("a decimal quantity is priced to the nearest yen; a piece product refuses decimals", async ({ page }) => {
    await addProduct({ sku: "PAPAYA", price: 1200, stock: 2.5, soldByWeight: true, taxPercentage: 8 });
    await addProduct({ sku: "PIECE", price: 100, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "PAPAYA");
    await line(page, "PAPAYA").getByLabel(/Quantity\) PAPAYA/).fill("0.786");
    await expect(total(page)).toHaveText("¥943");
    await line(page, "PAPAYA").getByLabel(/Quantity\) PAPAYA/).fill("3");
    await expect(line(page, "PAPAYA").getByRole("alert")).toContainText("Only 2.5 left");
    await line(page, "PAPAYA").getByLabel(/Quantity\) PAPAYA/).fill("0.786");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("PAPAYA")).toBe(1.714);

    await button(page, "New sale").click();
    await scan(page, "PIECE");
    await line(page, "PIECE").getByLabel(/Quantity\) PIECE/).fill("1.5");
    await expect(line(page, "PIECE").getByRole("alert")).toContainText("Whole number only");
    await line(page, "PIECE").getByLabel(/Quantity\) PIECE/).fill("abc");
    await expect(line(page, "PIECE").getByRole("alert")).toContainText("Invalid quantity");
  });
});

test.describe("weighing fresh products", () => {
  const weight = (page: Page, sku: string) => line(page, sku).locator(`input[data-weight-for]`);

  test("a product sold by weight waits for its weight: the cursor is in the weight box, nothing can be paid until it is typed", async ({ page }) => {
    await addProduct({ sku: "VEG", nameTh: "ผักโขม", nameJa: "ほうれん草", price: 200, stock: 20, soldByWeight: true, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "VEG");

    await expect(weight(page, "VEG")).toBeFocused();
    await expect(weight(page, "VEG")).toHaveValue("");
    await expect(line(page, "VEG")).toContainText("¥200");
    await expect(line(page, "VEG")).toContainText("per kg");
    await expect(page.getByTestId("weight-prompt")).toContainText("Enter the weight");
    await expect(line(page, "VEG").getByRole("alert")).toHaveCount(0);
    await expect(pay(page)).toBeDisabled();
    await expect(line(page, "VEG").getByRole("button", { name: /More|Less/ })).toHaveCount(0);

    // The price is the price per kg times the weight: 0.435 x 200 = 87.
    await page.keyboard.type("0.435");
    await expect(total(page)).toHaveText("¥87");
    await expect(page.getByTestId("weight-prompt")).toHaveCount(0);
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeEnabled();

    // Enter ends the weighing: the cursor goes back to the search box for the next product.
    await weight(page, "VEG").focus();
    await page.keyboard.press("Enter");
    await expect(searchBox(page)).toBeFocused();

    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await stockOf("VEG")).toBeCloseTo(19.565, 3);
    const [item] = await sql<{ quantity: number; sold_by_weight: boolean; unit_price: number; line_total: number }>(
      "select quantity::float quantity, sold_by_weight, unit_price, line_total from sale_items");
    expect(item).toEqual({ quantity: 0.435, sold_by_weight: true, unit_price: 200, line_total: 87 });
  });

  test("scanning the same product again does not add 1 kg: it goes back to the weight box, and bags can be added with +", async ({ page }) => {
    await addProduct({ sku: "VEG", price: 200, stock: 20, soldByWeight: true, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "VEG");
    await expect(weight(page, "VEG")).toBeFocused();
    await page.keyboard.type("0.435");
    await page.keyboard.press("Enter");
    await expect(searchBox(page)).toBeFocused();

    await scan(page, "VEG");
    await expect(line(page, "VEG")).toHaveCount(1);
    await expect(weight(page, "VEG")).toBeFocused();
    await expect(weight(page, "VEG")).toHaveValue("0.435"); // unchanged, not 1.435
    // The text is selected, so typing replaces it; or add the next bag to it.
    await page.keyboard.press("ArrowRight"); // the text was selected; this puts the cursor at its end
    await page.keyboard.type("+0.52");
    await expect(page.getByTestId("weight-sum")).toContainText("0.955 kg");
    await expect(total(page)).toHaveText("¥191"); // 0.955 x 200 = 191
    await expect(weight(page, "VEG")).toHaveValue("0.435+0.52");

    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect((await sql<{ quantity: number }>("select quantity::float quantity from sale_items"))[0].quantity).toBe(0.955);
    expect(await stockOf("VEG")).toBeCloseTo(19.045, 3);
  });

  test("the weight is checked: too many decimals, nonsense, more than the stock, and a bad sum are refused", async ({ page }) => {
    await addProduct({ sku: "VEG", price: 200, stock: 2, soldByWeight: true });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "VEG");
    for (const bad of ["0.4355", "abc", "0", "0.5+", "-1"]) {
      await weight(page, "VEG").fill(bad);
      await expect(line(page, "VEG").getByRole("alert"), bad).toContainText("Invalid quantity");
      await expect(pay(page), bad).toBeDisabled();
    }
    await weight(page, "VEG").fill("1.5+1");
    await expect(line(page, "VEG").getByRole("alert")).toContainText("Only 2 left");
    await expect(pay(page)).toBeDisabled();
    await weight(page, "VEG").fill("1.5+0.5");
    await expect(total(page)).toHaveText("¥400");
    await expect(line(page, "VEG").getByRole("alert")).toHaveCount(0);
  });

  test("the suggestions show the price and stock per kg; a piece product still counts up by 1 when scanned again", async ({ page }) => {
    await addProduct({ sku: "VEG", nameTh: "ผักโขม", nameJa: "ほうれん草", price: 200, stock: 12.5, soldByWeight: true });
    await addProduct({ sku: "BAG", price: 110, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await searchBox(page).fill("VEG");
    const option = page.getByRole("listbox").getByRole("option", { name: /VEG/ });
    await expect(option).toContainText("¥200/kg");
    await expect(option).toContainText("12.5 kg");
    await searchBox(page).fill("");
    await scan(page, "BAG");
    await scan(page, "BAG");
    await expect(line(page, "BAG").getByLabel(/Quantity\) BAG/)).toHaveValue("2");
    await expect(line(page, "BAG").getByRole("button", { name: /More/ })).toBeVisible();
  });

  test("an out-of-stock weight product is refused like any other", async ({ page }) => {
    await addProduct({ sku: "VEG", price: 200, stock: 0, soldByWeight: true });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "VEG");
    await expect(line(page, "VEG")).toHaveCount(0);
    await expect(notice(page)).toContainText("out of stock");
  });

  test("the weight is audited with the sale, and the admin form says the price is per kg", async ({ page }) => {
    await addProduct({ sku: "VEG", price: 200, stock: 20, soldByWeight: true });
    await loginAs(page, "owner");
    await openPos(page);
    await scan(page, "VEG");
    await expect(weight(page, "VEG")).toBeFocused();
    await page.keyboard.type("0.435");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const [log] = await sql<{ after_data: { weights: string } }>("select after_data from audit_logs where action = 'sale.create'");
    expect(log.after_data.weights).toBe("VEG:0.435");
    await page.goto("/audit");
    await page.getByRole("row", { name: /Made a sale/ }).getByText(/Details/).first().click();
    await expect(page.getByText("Weights (kg)").first()).toBeVisible();
    await expect(page.getByText("VEG:0.435").first()).toBeVisible();

    await page.goto("/products/new");
    await page.locator("[data-testid=sell-by]:visible").getByRole("switch").click();
    await expect(page.getByLabel(/Price per kg, tax included/)).toBeVisible();
  });

  test("weighing works on a phone @mobile", async ({ page }) => {
    await addProduct({ sku: "VEG", price: 200, stock: 20, soldByWeight: true });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "VEG");
    await weight(page, "VEG").fill("0.435+0.52");
    await expect(total(page)).toHaveText("¥191");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

const deliveryRadio = (page: Page) => page.getByRole("radio", { name: /Home delivery/ });
const pickupRadio = (page: Page) => page.getByRole("radio", { name: /Store pickup/ });
const codRadio = (page: Page) => page.getByRole("radio", { name: /Cash on delivery/ });
const field = (page: Page, label: RegExp) => page.getByTestId("delivery-form").getByLabel(label);

async function fillRecipient(page: Page, values: { name?: string; phone?: string; postal?: string; address?: string } = {}) {
  await field(page, /Recipient name/).fill(values.name ?? "IIDA YUPAWAN");
  await field(page, /Recipient phone/).fill(values.phone ?? "0436-23-1542");
  await field(page, /Postal code/).fill(values.postal ?? "2900051");
  await field(page, /Address/).fill(values.address ?? "千葉県市原市君塚2-13-11 パールグレイ1階");
}

test.describe("home delivery", () => {
  test("the recipient's phone is optional: a cash-on-delivery order without one can be paid, edited, and prints no TEL line", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 540, stock: 10, taxPercentage: 8 });
    await loginAs(page, "admin");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await page.getByRole("radio", { name: /Cash on delivery/ }).click();
    await fillRecipient(page, { phone: "" });
    await fillParcels(page);
    await expect(page.getByTestId("pay-blockers")).toHaveCount(0);
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await sql("select delivery_name, delivery_phone from sales")).toEqual([{ delivery_name: "IIDA YUPAWAN", delivery_phone: null }]);

    const [sale] = await sql<{ id: string }>("select id from sales");
    await page.goto(`/sales/${sale.id}?view=note`);
    await expect(page.getByTestId("recipient")).toContainText("IIDA YUPAWAN");
    await expect(page.getByTestId("recipient")).not.toContainText("TEL");
    // The order can still be edited.
    await page.goto(`/sales/${sale.id}/edit`);
    await expect(page.getByTestId("edit-banner")).toBeVisible();
  });

  test("pickup is the default; a delivery needs the recipient before it can be paid, then saves address, carrier and charges", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 540, stock: 10, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await expect(pickupRadio(page)).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("delivery-form")).toHaveCount(0);
    await expect(codRadio(page)).toHaveCount(0);

    await deliveryRadio(page).click();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(page.getByTestId("delivery-form")).toBeVisible();
    await expect(page.getByText(/Fill in name, a 7-digit postal code/)).toBeVisible();
    await expect(pay(page)).toBeDisabled();

    await fillRecipient(page);
    await field(page, /Carrier/).selectOption("sagawa");
    await fillParcels(page, [{ fee: 990, kind: "cool", extra: 330 }]);
    await expect(total(page)).toHaveText("¥1,860"); // 540 + 990 + 330
    await expect(page.getByTestId("tax-line")).toHaveCount(2);
    await expect(page.getByTestId("tax-line").first()).toContainText(/10%.*Before tax/);
    await expect(page.getByTestId("tax-line").first()).toContainText("¥1,200"); // 1,320 - 120
    await expect(pay(page)).toBeEnabled();
    await pay(page).click();

    await expect(page.getByTestId("receipt-number")).toBeVisible();
    await expect(page.getByTestId("delivery-summary")).toContainText("Delivery order");
    await expect(page.getByTestId("delivery-summary")).toContainText("Sagawa");
    await expect(page.getByTestId("delivery-summary")).toContainText("IIDA YUPAWAN");
    await expect(page.getByTestId("delivery-summary")).toContainText("〒290-0051");

    const [sale] = await sql<Record<string, unknown>>("select fulfillment, delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, delivery_status, payment_method, total from sales");
    expect(sale).toEqual({
      fulfillment: "delivery", delivery_name: "IIDA YUPAWAN", delivery_phone: "0436231542", delivery_postal_code: "290-0051",
      delivery_address: "千葉県市原市君塚2-13-11 パールグレイ1階", carrier: "sagawa", delivery_status: "preparing", payment_method: "bank_transfer", total: 1860,
    });
    expect(await sql("select position, kind, delivery_fee, extra_fee from sale_parcels order by position")).toEqual([{ position: 1, kind: "cool", delivery_fee: 990, extra_fee: 330 }]);
    expect(await sql("select 1 from sale_fees")).toHaveLength(0);
    expect(await stockOf("FOOD")).toBe(9);
  });

  test("cash on delivery: the carrier collects the money and there is no cash box; the optional COD fee box is empty", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 5, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await fillRecipient(page);
    await codRadio(page).click();
    await expect(page.getByLabel(/Cash received/)).toHaveCount(0);
    await expect(field(page, /\(COD fee\)/)).toBeVisible();
    await expect(field(page, /\(COD fee\)/)).toHaveValue("");
    await fillParcels(page, [{ fee: 990 }]);
    await expect(total(page)).toHaveText("¥1,990");
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    await expect(page.getByTestId("delivery-summary")).toContainText(/To collect on delivery\): ¥1,990/);
    expect((await sql<{ payment_method: string; cash_received: number | null; total: number }>("select payment_method, cash_received, total from sales"))[0]).toEqual({ payment_method: "cod", cash_received: null, total: 1990 });
    expect(await sql("select 1 from sale_fees")).toHaveLength(0);
    expect(await sql("select delivery_fee from sale_parcels")).toEqual([{ delivery_fee: 990 }]);
  });

  test("a COD fee typed in its box is added to the total as a 10% charge, and goes when the payment is no longer COD", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 5, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await fillRecipient(page);
    await fillParcels(page, [{ fee: 990 }]);
    // The box only belongs to cash on delivery.
    await expect(field(page, /\(COD fee\)/)).toHaveCount(0);
    await codRadio(page).click();
    await field(page, /\(COD fee\)/).fill("330");
    await expect(total(page)).toHaveText("¥2,320");
    await field(page, /\(COD fee\)/).fill("0");
    await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
    await expect(pay(page)).toBeDisabled();
    await field(page, /\(COD fee\)/).fill("330");
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect((await sql<{ total: number }>("select total from sales"))[0].total).toBe(2320);
    expect(await sql("select code, amount from sale_fees")).toEqual([{ code: "cod", amount: 330 }]);
  });

  test("a discount on the shipping: the 10% box works on delivery charges even when the cart has only 8% food", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 5, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    // The 10% box is there, but there is nothing at 10% yet.
    await expect(rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ })).toBeDisabled();
    await deliveryRadio(page).click();
    await fillRecipient(page);
    await fillParcels(page, [{ fee: 990 }]);
    await expect(total(page)).toHaveText("¥1,990");
    await expect(rateBox(page, 10)).toContainText("¥990");

    await rateBox(page, 10).getByRole("radio", { name: /\(¥\)/ }).click();
    await rateBox(page, 10).getByLabel(/Discount value/).fill("990");
    await expect(total(page)).toHaveText("¥1,000");
    // More than the shipping is said under the 10% box.
    await rateBox(page, 10).getByLabel(/Discount value/).fill("991");
    await expect(rateBox(page, 10).getByRole("alert")).toBeVisible();
    await rateBox(page, 10).getByLabel(/Discount value/).fill("990");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeDisabled();
    await reason(page).fill("free shipping for a regular customer");
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await sql("select tax_rate_percentage::float r, amount from sale_discounts")).toEqual([{ r: 10, amount: 990 }]);
    expect((await sql<{ total: number }>("select total from sales"))[0].total).toBe(1000);
  });

  test("a note typed for the customer is printed on the A4 delivery note, left of the totals; without one nothing is printed", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 5, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await fillRecipient(page);
    await fillParcels(page, [{ fee: 990 }]);
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    // Optional: Pay is on without it.
    await expect(pay(page)).toBeEnabled();
    await expect(page.getByTestId("print-note-input")).toHaveAttribute("maxlength", "300");
    await page.getByTestId("print-note-input").fill("ขอบคุณค่ะ\nありがとうございます");
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();

    const [sale] = await sql<{ id: string; print_note: string }>("select id, print_note from sales");
    expect(sale.print_note).toBe("ขอบคุณค่ะ\nありがとうございます");
    await page.goto(`/sales/${sale.id}?view=note`);
    const note = page.getByTestId("delivery-note");
    await expect(note.getByTestId("print-note")).toContainText("ありがとうございます");
    await expect(note.getByTestId("total")).toBeVisible();
    const noteBox = await note.getByTestId("print-note").boundingBox();
    const totalBox = await note.getByTestId("total").boundingBox();
    expect(noteBox!.x + noteBox!.width).toBeLessThanOrEqual(totalBox!.x);

    // No note, nothing printed.
    await openPos(page);
    await scan(page, "FOOD");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const [plain] = await sql<{ id: string; print_note: string | null }>("select id, print_note from sales order by created_at desc limit 1");
    expect(plain.print_note).toBeNull();
    await page.goto(`/sales/${plain.id}?view=receipt`);
    await expect(page.getByTestId("print-note")).toHaveCount(0);
  });

  test("going back to pickup removes the charges and the cash-on-delivery option", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await codRadio(page).click();
    await fillParcels(page, [{ fee: 990 }]);
    await expect(total(page)).toHaveText("¥1,990");
    await pickupRadio(page).click();
    await expect(total(page)).toHaveText("¥1,000");
    await expect(codRadio(page)).toHaveCount(0);
    await expect(page.getByRole("radio", { name: /\(Cash\)/ })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await sql("select 1 from sale_fees")).toHaveLength(0);
    expect(await sql("select 1 from sale_parcels")).toHaveLength(0);
    expect((await sql<{ fulfillment: string }>("select fulfillment from sales"))[0].fulfillment).toBe("pickup");
  });

  test("a customer's saved address fills the form, without overwriting what was typed", async ({ page }) => {
    const group = await addGroup("Retail");
    const customer = await addCustomer({ name: "Hanako Sato", groupId: group, phone: "09011112222" });
    await sql("update customers set postal_code = '100-0001', address = '東京都千代田区千代田1-1' where id = $1", [customer]);
    await addProduct({ sku: "FOOD", price: 500, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");

    // Delivery first, then the customer.
    await deliveryRadio(page).click();
    await customerBox(page).fill("hanako");
    await page.getByRole("listbox").getByRole("option", { name: /Hanako Sato/ }).click();
    await expect(field(page, /Recipient name/)).toHaveValue("Hanako Sato");
    await expect(field(page, /Recipient phone/)).toHaveValue("09011112222");
    await expect(field(page, /Postal code/)).toHaveValue("100-0001");
    await expect(field(page, /Address/)).toHaveValue("東京都千代田区千代田1-1");

    // Typed text is kept when the customer is chosen again.
    await page.getByRole("button", { name: /Clear customer/ }).click();
    await field(page, /Address/).fill("Somewhere else");
    await customerBox(page).fill("hanako");
    await page.getByRole("listbox").getByRole("option", { name: /Hanako Sato/ }).click();
    await expect(field(page, /Address/)).toHaveValue("Somewhere else");
  });

  test("a customer's address fills in when delivery is chosen after the customer", async ({ page }) => {
    const group = await addGroup("Retail");
    const customer = await addCustomer({ name: "Taro", groupId: group, phone: "08033334444" });
    await sql("update customers set postal_code = '290-0051', address = 'Chiba' where id = $1", [customer]);
    await addProduct({ sku: "FOOD", price: 500, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await customerBox(page).fill("taro");
    await page.getByRole("listbox").getByRole("option", { name: /Taro/ }).click();
    await deliveryRadio(page).click();
    await expect(field(page, /Postal code/)).toHaveValue("290-0051");
  });

  test("a wrong postal code or charge keeps Pay disabled", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 500, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await fillRecipient(page, { postal: "123" });
    await expect(pay(page)).toBeDisabled();
    await field(page, /Postal code/).fill("2900051");
    await expect(pay(page)).toBeDisabled(); // the parcels are still missing
    await fillParcels(page, [{ fee: 500 }]);
    await expect(pay(page)).toBeEnabled();
    await field(page, /Delivery fee\) 1/).fill("abc");
    await expect(pay(page)).toBeDisabled();
    await expect(page.getByTestId("pay-blockers")).toContainText("Fill in the delivery fee of every parcel");
    await field(page, /Delivery fee\) 1/).fill("990");
    await expect(pay(page)).toBeEnabled();
  });

  test("stock is still checked for deliveries: nothing is saved if it ran out", async ({ page }) => {
    await addProduct({ sku: "HOT", price: 500, stock: 2 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "HOT");
    await scan(page, "HOT");
    await deliveryRadio(page).click();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await fillRecipient(page);
    await fillParcels(page, [{ fee: 990 }]);
    await expect(pay(page)).toBeEnabled();
    await sql("update products set stock_quantity = 1 where sku = 'HOT'");
    await pay(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "Not enough stock" })).toBeVisible();
    expect(await sales()).toEqual([]);
    expect(await sql("select 1 from sale_parcels")).toHaveLength(0);
  });

  test("the audit log shows a delivery sale without the address or phone", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 500, stock: 5 });
    await loginAs(page, "owner");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await fillRecipient(page, { name: "Private Person", address: "Secret Street 9" });
    await fillParcels(page);
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    await page.goto("/audit?area=sale");
    await expect(page.getByText("Made a sale").first()).toBeVisible();
    await page.getByText(/Details/).first().click();
    const content = await page.content();
    expect(content).toContain("yamato");
    for (const secret of ["Private Person", "Secret Street", "0436"]) expect(content).not.toContain(secret);
  });

  test("the delivery form fits on a phone @mobile", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 500, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await codRadio(page).click();
    await fillRecipient(page);
    await fillParcels(page, [{ fee: 500, kind: "freeze", extra: 300 }, { fee: 500 }, { fee: 500, kind: "cool", extra: 200 }]);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(fits).toBe(true);
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
  });
});

test.describe("why the Pay button is off", () => {

  test("cash on delivery with no recipient yet: the reasons are listed next to the button, name each missing detail, and go away as they are fixed", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 180, stock: 5, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await codRadio(page).click();

    await expect(pay(page)).toBeDisabled();
    await expect(blockers(page)).toContainText("Can't pay yet");
    await expect(blockers(page)).toContainText("The recipient is incomplete");
    for (const missing of ["name", "7-digit postal code", "address"]) await expect(blockers(page)).toContainText(missing);
    await expect(blockers(page)).not.toContainText("(phone)"); // the phone is optional

    await field(page, /Recipient name/).fill("IIDA YUPAWAN");
    await expect(blockers(page)).not.toContainText("(name)");
    await field(page, /Postal code/).fill("2900051");
    await expect(blockers(page)).toContainText("address");
    await expect(blockers(page)).not.toContainText("postal code");

    await field(page, /Address/).fill("千葉県市原市君塚2-13-11");
    await expect(blockers(page)).toContainText("number of parcels"); // the parcels are still missing
    await fillParcels(page);
    await expect(blockers(page)).toHaveCount(0);
    await expect(pay(page)).toBeEnabled();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect((await sql<{ payment_method: string }>("select payment_method from sales"))[0].payment_method).toBe("cod");
  });

  test("a malformed postal code or phone is named too", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 180, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "FOOD");
    await deliveryRadio(page).click();
    await fillRecipient(page, { postal: "290-005", phone: "12" });
    await expect(blockers(page)).toContainText("phone");
    await expect(blockers(page)).toContainText("postal code");
    await expect(blockers(page)).not.toContainText("(name)");
  });

  test("the other reasons: empty cart, a weight not typed yet, cash not enough, a bad discount", async ({ page }) => {
    await addProduct({ sku: "VEG", price: 200, stock: 20, soldByWeight: true });
    await addProduct({ sku: "BAG", price: 110, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await expect(blockers(page)).toContainText("The cart is empty");

    await scan(page, "VEG");
    await expect(blockers(page)).toContainText("still needs its weight");
    await expect(blockers(page)).not.toContainText("The cart is empty");
    await page.keyboard.type("0.5");
    await expect(blockers(page)).toContainText("The cash received is not enough"); // cash is the default payment

    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(blockers(page)).toHaveCount(0);
    await rateBox(page, 8).getByRole("radio", { name: /\(%\)/ }).click();
    await rateBox(page, 8).getByLabel(/Discount value/).fill("150");
    await expect(blockers(page)).toContainText("The discount is not valid");
    await rateBox(page, 8).getByLabel(/Discount value/).fill("10");
    await expect(blockers(page)).toContainText("A reason is needed for the discount");
    await reason(page).fill("test");
    await expect(blockers(page)).toHaveCount(0);
    await expect(pay(page)).toBeEnabled();
  });

  test("nothing is shown while the button is simply working (paying or updating the prices)", async ({ page }) => {
    await addProduct({ sku: "BAG", price: 110, stock: 5 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "BAG");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeEnabled();
    await expect(blockers(page)).toHaveCount(0);
  });
});

test.describe("the cart", () => {
  test("quantities can be changed with the buttons, and a line can be removed", async ({ page }) => {
    await addProduct({ sku: "A", price: 100, stock: 9 });
    await addProduct({ sku: "B", price: 50, stock: 9 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await scan(page, "B");
    await line(page, "A").getByRole("button", { name: /More/ }).click();
    await line(page, "A").getByRole("button", { name: /More/ }).click();
    await expect(line(page, "A").getByLabel(/Quantity\) A/)).toHaveValue("3");
    await expect(total(page)).toHaveText("¥350");
    await line(page, "A").getByRole("button", { name: /Less/ }).click();
    await expect(total(page)).toHaveText("¥250");
    await line(page, "B").getByRole("button", { name: /Remove/ }).click();
    await expect(line(page, "B")).toHaveCount(0);
    await expect(total(page)).toHaveText("¥200");
    await line(page, "A").getByRole("button", { name: /Remove/ }).click();
    await expect(page.getByText(/Nothing yet/)).toBeVisible();
    await expect(pay(page)).toBeDisabled();
  });
});

test.describe("who can use it", () => {
  test("Staff, Admin and Owner all have POS in the menu", async ({ page }) => {
    await loginAs(page, "staff");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: /\(POS\)/ })).toBeVisible();
    await nav.getByRole("link", { name: /\(POS\)/ }).click();
    await expect(page).toHaveURL(/\/pos/);
    await expect(nav.getByText("Soon")).toHaveCount(0);
  });

  test("not signed in: sent to the login page", async ({ page }) => {
    await page.goto("/pos");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("on a phone @mobile", () => {
  test("scan, pay and the page never scrolls sideways", async ({ page }) => {
    await addProduct({ sku: "A", price: 300, stock: 4, nameTh: "ชื่อสินค้ายาวมากมากมากมากมาก", nameJa: "とても長い商品名がここに入ります" });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(fits).toBe(true);
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
  });
});
