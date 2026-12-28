import { expect, test, type Page } from "@playwright/test";
import { addPack, addProduct, button, fillParcels, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const pay = (page: Page) => button(page, "Pay");

async function scan(page: Page, code: string) {
  await searchBox(page).fill(code);
  await searchBox(page).press("Enter");
}

async function openRegister(page: Page) {
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
}

// Sells one MILK (¥108, 8%) and one BAG (¥110, 10%) for cash.
async function sellCash(page: Page) {
  await openRegister(page);
  await scan(page, "MILK");
  await scan(page, "BAG");
  await page.getByRole("button", { name: "¥1,000" }).click();
  await pay(page).click();
  await expect(page.getByTestId("receipt-number")).toBeVisible();
  return (await sql<{ id: string }>("select id from sales order by created_at desc limit 1"))[0].id;
}

async function sellCodDelivery(page: Page) {
  await openRegister(page);
  await scan(page, "FOOD");
  await page.getByRole("radio", { name: /Home delivery/ }).click();
  const form = page.getByTestId("delivery-form");
  await form.getByLabel(/Recipient name/).fill("IIDA YUPAWAN");
  await form.getByLabel(/Recipient phone/).fill("0436-23-1542");
  await form.getByLabel(/Postal code/).fill("2900051");
  await form.getByLabel(/Address/).fill("千葉県市原市君塚2-13-11 パールグレイ1階");
  await page.getByRole("radio", { name: /Cash on delivery/ }).click();
  await fillParcels(page, [{ fee: 990 }]);
  await pay(page).click();
  await expect(page.getByTestId("receipt-number")).toBeVisible();
  return (await sql<{ id: string }>("select id from sales order by created_at desc limit 1"))[0].id;
}

async function stock() {
  await addProduct({ sku: "MILK", nameTh: "นมสด", nameJa: "牛乳", price: 108, stock: 10, taxPercentage: 8 });
  await addProduct({ sku: "BAG", nameTh: "ถุงผ้า", nameJa: "エコバッグ", price: 110, stock: 10, taxPercentage: 10 });
  await addProduct({ sku: "FOOD", nameTh: "อาหาร", nameJa: "食品", price: 1000, stock: 10, taxPercentage: 8 });
}

test.describe("the receipt", () => {
  test("opens from the register and shows the store, the T-number, the lines with ※, tax per rate and the change", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    await sellCash(page);

    const popup = page.waitForEvent("popup");
    await page.getByRole("link", { name: /\(Receipt \/ Print\)/ }).click();
    const receipt = await popup;
    const view = receipt.getByTestId("receipt");
    await expect(view).toBeVisible();

    const number = (await sql<{ receipt_number: string }>("select receipt_number from sales"))[0].receipt_number;
    await expect(receipt.getByTestId("receipt-no")).toHaveText(number);
    await expect(receipt.getByTestId("store-header")).toContainText("株式会社 プラトーン・アジアンフード");
    await expect(receipt.getByTestId("store-header")).toContainText("〒290-0051 千葉県市原市君塚2-13-11 パールグレイ1階");
    await expect(receipt.getByTestId("store-header")).toContainText("TEL 0436-23-1542");
    await expect(receipt.getByTestId("t-number")).toHaveText("登録番号 T9040001055774");

    const lines = receipt.getByTestId("receipt-lines");
    await expect(lines).toContainText("※牛乳");
    await expect(lines.getByTestId("line-no")).toHaveText(["1.", "2."]); // a running number in front of each product
    await expect(lines).toContainText("นมสด");
    await expect(lines).toContainText("エコバッグ");
    await expect(lines).not.toContainText("※エコバッグ");
    await expect(receipt.getByTestId("total")).toHaveText("¥218");
    await expect(receipt.getByTestId("tax-10")).toContainText("¥100"); // 110 - tax 10
    await expect(receipt.getByTestId("tax-8")).toContainText("¥100"); // 108 - tax 8
    await expect(receipt.getByTestId("tax-8")).toContainText("軽減税率8%対象（税抜）");
    await expect(receipt.getByTestId("tax-8")).toContainText("消費税（8%）");
    await expect(receipt.getByTestId("tax-total")).toContainText("消費税計");
    await expect(receipt.getByTestId("tax-total")).toContainText("¥18"); // 10 + 8
    await expect(receipt.getByTestId("receipt")).not.toContainText("レシート");
    // The slip has no "お支払い 現金" line; the amount received and the change are there.
    await expect(receipt.getByTestId("payment")).not.toContainText("お支払い");
    await expect(receipt.getByTestId("payment")).not.toContainText("現金");
    await expect(receipt.getByTestId("payment")).toContainText("¥1,000");
    await expect(receipt.getByTestId("payment")).toContainText("¥782");
    await expect(view).toContainText("※印は軽減税率(8%)対象商品です");
    // A pickup has no delivery note.
    await expect(receipt.getByRole("link", { name: /Delivery note/ })).toHaveCount(0);
  });

  test("a cash-on-delivery sale has an A4 delivery note with the recipient, the charges and what to collect", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellCodDelivery(page);

    const popup = page.waitForEvent("popup");
    await page.getByRole("link", { name: /\(Delivery note\)/ }).click();
    const note = await popup;
    await expect(note).toHaveURL(new RegExp(`/sales/${id}\\?view=note`));

    const view = note.getByTestId("delivery-note");
    await expect(view).toContainText("納品書");
    await expect(note.getByTestId("recipient")).toContainText("IIDA YUPAWAN 様");
    await expect(note.getByTestId("recipient")).toContainText("〒290-0051");
    await expect(note.getByTestId("recipient")).toContainText("千葉県市原市君塚2-13-11 パールグレイ1階");
    await expect(note.getByTestId("recipient")).toContainText("TEL 0436231542");
    await expect(view.getByTestId("total")).toContainText("1,990円"); // the delivery note prints 円 after its totals, never the ¥ sign
    // The total is printed once, at the bottom with the tax summary (no separate total box at the top).
    await expect(view.getByTestId("total")).toHaveCount(1);
    await expect(view).not.toContainText("代引きご請求金額");
    // The shipping fee is a parcel now: it is in the shipping information block.
    await expect(note.getByTestId("parcels")).toContainText("発送個数 1個");
    await expect(note.getByTestId("parcel-fee")).toContainText("送料");
    await expect(note.getByTestId("parcel-fee")).toContainText("990");
    await expect(note.getByTestId("payment")).toContainText("代金引換");
    // The A4 note also has the Thai words.
    await expect(note.getByTestId("payment")).toContainText("การชำระเงิน");
    await expect(note.getByTestId("payment-thai")).toHaveText("ชำระเงินสดปลายทาง");
    await expect(note.getByTestId("tax-10")).toContainText("90円"); // 990 incl: tax 90
    await expect(view).toContainText("配送業者: ヤマト運輸");
    await expect(view).toContainText("T9040001055774");

    // The receipt of the same sale is one click away, and back again.
    await note.getByRole("link", { name: /\(Receipt\)/ }).click();
    await expect(note.getByTestId("receipt")).toBeVisible();
    await expect(note.getByTestId("delivery-note")).toHaveCount(0);
  });

  test("on the delivery note a pack's name sits beside the product name (no extra line), and amounts have no ¥ sign", async ({ page }) => {
    const beans = await addProduct({ sku: "BEAN", nameTh: "ถั่ว", nameJa: "豆", price: 350, stock: 30, taxPercentage: 8 });
    await addPack({ productId: beans, contents: 10, price: 3000 }); // a box (箱 / กล่อง) of 10
    await loginAs(page, "staff");
    await openRegister(page);
    await page.getByRole("combobox", { name: /Scan or search a product/ }).fill("BEAN");
    await page.getByRole("listbox").getByRole("option").nth(1).click(); // the pack
    await page.getByRole("radio", { name: /Home delivery/ }).click();
    const form = page.getByTestId("delivery-form");
    await form.getByLabel(/Recipient name/).fill("Taro");
    await form.getByLabel(/Postal code/).fill("2900051");
    await form.getByLabel(/Address/).fill("千葉県市原市");
    await fillParcels(page);
    await page.getByRole("radio", { name: /Cash on delivery/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const [sale] = await sql<{ id: string }>("select id from sales order by created_at desc limit 1");

    await page.goto(`/sales/${sale.id}?view=note`);
    const lines = page.getByTestId("note-lines");
    await expect(lines).toContainText("※豆（箱）");          // the Japanese name, then the pack name
    await expect(lines).toContainText("ถั่ว (กล่อง)");        // the Thai name, then the pack name
    await expect(lines).not.toContainText("(10)");            // no separate line with the contents
    await expect(lines).toContainText("3,000");
    await expect(lines).not.toContainText("3,000/");          // the unit price carries no pack name after it
    await expect(page.getByTestId("delivery-note")).not.toContainText("¥");
    // The receipt keeps its own format.
    await page.goto(`/sales/${sale.id}`);
    await expect(page.getByTestId("receipt-lines")).toContainText("¥3,000");
  });

  test("a pickup sale asked for as a delivery note shows the receipt instead", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellCash(page);
    await page.goto(`/sales/${id}?view=note`);
    await expect(page.getByTestId("receipt")).toBeVisible();
    await expect(page.getByTestId("delivery-note")).toHaveCount(0);
  });

  test("the line with the T-number is left out when the store has none", async ({ page }) => {
    await stock();
    await sql("update store_settings set t_number = null");
    await loginAs(page, "staff");
    const id = await sellCash(page);
    await page.goto(`/sales/${id}`);
    await expect(page.getByTestId("store-header")).toContainText("株式会社");
    await expect(page.getByTestId("t-number")).toHaveCount(0);
  });

  test("a weight product prints its decimal quantity", async ({ page }) => {
    await addProduct({ sku: "MEAT", nameTh: "หมู", nameJa: "豚肉", price: 1200, stock: 10, taxPercentage: 8, soldByWeight: true });
    await loginAs(page, "staff");
    await openRegister(page);
    await scan(page, "MEAT");
    await page.getByLabel(/Quantity\) MEAT/).fill("0.786");
    await page.getByRole("radio", { name: /Bank transfer/ }).click();
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const id = (await sql<{ id: string }>("select id from sales"))[0].id;
    await page.goto(`/sales/${id}`);
    await expect(page.getByTestId("receipt-lines")).toContainText("0.786 kg × ¥1,200/kg");
    await expect(page.getByTestId("receipt-lines")).toContainText("¥943"); // 1,200 x 0.786 = 943.2
    await expect(page.getByTestId("payment")).toContainText("銀行振込");
  });

  test("printing shows only the paper: no menu, header or buttons", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellCash(page);
    await page.goto(`/sales/${id}`);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(button(page, "Print")).toBeVisible();

    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
    await expect(button(page, "Print")).toBeHidden();
    await expect(page.locator("header")).toBeHidden();
    await expect(page.getByTestId("receipt")).toBeVisible();
  });
});

test.describe("who can see a receipt", () => {
  test("a cashier can open a sale another cashier made, and so can the owner", async ({ page }) => {
    await stock();
    await loginAs(page, "staff", { email: "a@x.test", name: "Cashier A" });
    const id = await sellCash(page);
    await page.goto(`/sales/${id}`);
    await expect(page.getByTestId("receipt")).toBeVisible();

    await page.context().clearCookies();
    await loginAs(page, "staff", { email: "b@x.test", name: "Cashier B" });
    await page.goto(`/sales/${id}`);
    await expect(page.getByTestId("receipt")).toBeVisible();

    await page.context().clearCookies();
    await loginAs(page, "owner");
    await page.goto(`/sales/${id}`);
    await expect(page.getByTestId("receipt")).toBeVisible();
  });

  test("a made-up or unknown id is not found, and signed out is sent to login", async ({ page }) => {
    await loginAs(page, "owner");
    for (const path of ["/sales/not-an-id", "/sales/00000000-0000-4000-8000-000000000000"]) {
      await page.goto(path);
      await expect(page.locator("body"), path).toContainText(/could not be found/i);
    }
    await page.context().clearCookies();
    await page.goto("/sales/00000000-0000-4000-8000-000000000000");
    await expect(page).toHaveURL(/\/login/);
  });

  test("a user without any sale permission sees the no-access page", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellCash(page);
    await sql("delete from role_permissions where role_id = (select id from roles where code = 'staff') and permission_id in (select id from permissions where code in ('sale.create', 'sale.view'))");
    await page.goto(`/sales/${id}`);
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.getByTestId("receipt")).toHaveCount(0);
  });
});

test.describe("on a phone @mobile", () => {
  test("the receipt and the delivery note fit the screen", async ({ page }) => {
    await stock();
    await loginAs(page, "staff");
    const id = await sellCodDelivery(page);
    for (const url of [`/sales/${id}`, `/sales/${id}?view=note`]) {
      await page.goto(url);
      await expect(page.getByTestId(url.includes("note") ? "delivery-note" : "receipt")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });
});
