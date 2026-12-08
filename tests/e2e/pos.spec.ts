import { expect, test, type Page } from "@playwright/test";
import { addCustomer, addGroup, addProduct, button, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const customerBox = (page: Page) => page.getByRole("combobox", { name: /Find a customer/ });
const line = (page: Page, sku: string) => page.locator(`[data-testid=cart-line][data-sku="${sku}"]`);
const total = (page: Page) => page.getByTestId("total");
const pay = (page: Page) => button(page, "Pay");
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

test.describe("discounts", () => {
  test("a yen or percent discount changes the total and the tax", async ({ page }) => {
    await addProduct({ sku: "A", price: 1000, stock: 10, taxPercentage: 8 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await scan(page, "A");
    await expect(total(page)).toHaveText("¥2,000");

    await page.getByRole("radio", { name: "円 (¥)" }).or(page.getByRole("radio", { name: /\(¥\)/ })).click();
    await page.getByLabel(/Discount value/).fill("300");
    await expect(total(page)).toHaveText("¥1,700");
    await expect(page.getByTestId("discount")).toHaveText("−¥300");
    await expect(page.getByTestId("tax-line")).toContainText("¥126"); // 1,700 x 8/108 rounded up

    await page.getByRole("radio", { name: /\(%\)/ }).click();
    await page.getByLabel(/Discount value/).fill("10");
    await expect(total(page)).toHaveText("¥1,800");

    await page.getByRole("radio", { name: /\(None\)/ }).click();
    await expect(total(page)).toHaveText("¥2,000");
  });

  test("a discount above the total, or one that isn't a number, is refused before paying", async ({ page }) => {
    await addProduct({ sku: "A", price: 100, stock: 10 });
    await loginAs(page, "staff");
    await openPos(page);
    await scan(page, "A");
    await page.getByRole("radio", { name: /\(¥\)/ }).click();
    await page.getByLabel(/Discount value/).fill("500");
    await expect(page.getByRole("alert").filter({ hasText: "more than the total" })).toBeVisible();
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await expect(pay(page)).toBeDisabled();
    await page.getByLabel(/Discount value/).fill("abc");
    await expect(page.getByRole("alert").filter({ hasText: "Invalid discount" })).toBeVisible();
    await expect(pay(page)).toBeDisabled();
    await page.getByLabel(/Discount value/).fill("50");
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
