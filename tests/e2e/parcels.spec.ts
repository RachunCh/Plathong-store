import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, fillParcels, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const searchBox = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const form = (page: Page) => page.locator("[data-testid=delivery-form]:visible");
const rows = (page: Page) => page.locator("[data-testid=parcel-row]:visible");
const pay = (page: Page) => button(page, "Pay");

async function startDelivery(page: Page) {
  await addProduct({ sku: "FOOD", price: 1000, stock: 20, taxPercentage: 8 });
  await loginAs(page, "staff");
  await page.goto("/pos");
  await expect(searchBox(page)).toBeVisible();
  await searchBox(page).fill("FOOD");
  await searchBox(page).press("Enter");
  await page.getByRole("radio", { name: /Home delivery/ }).click();
  await form(page).getByLabel(/Recipient name/).fill("IIDA YUPAWAN");
  await form(page).getByLabel(/Postal code/).fill("2900051");
  await form(page).getByLabel(/Address/).fill("千葉県市原市君塚2-13-11");
  await page.getByRole("radio", { name: /Bank transfer/ }).click();
}

test.describe("parcels of a home delivery", () => {
  test("one box for the number of parcels; each parcel gets a delivery fee, a type, and an additional fee only for cool and freeze", async ({ page }) => {
    await startDelivery(page);
    await expect(form(page).getByTestId("parcel-count")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await expect(pay(page)).toBeDisabled();
    await expect(page.getByTestId("pay-blockers")).toContainText("Enter the number of parcels");

    await form(page).getByTestId("parcel-count").fill("3");
    await expect(rows(page)).toHaveCount(3);
    await expect(form(page).getByLabel(/Additional fee\) \d$/)).toHaveCount(0); // all Normal to begin with
    await expect(page.getByTestId("pay-blockers")).toContainText("Fill in the delivery fee of every parcel");

    await form(page).getByLabel(/Delivery fee\) 1$/).fill("200");
    await form(page).getByLabel(/Type\) 1$/).selectOption({ label: "แช่แข็ง (Freeze)" });
    await expect(form(page).getByLabel(/Additional fee\) 1$/)).toBeVisible();
    await expect(form(page).getByLabel(/Additional fee\) 2$/)).toHaveCount(0);
    await form(page).getByLabel(/Delivery fee\) 2$/).fill("100");
    await form(page).getByLabel(/Delivery fee\) 3$/).fill("300");
    await expect(pay(page)).toBeDisabled(); // the freeze parcel still needs its additional fee
    await form(page).getByLabel(/Additional fee\) 1$/).fill("600");
    await expect(pay(page)).toBeEnabled();
    await expect(page.getByTestId("total")).toHaveText("¥2,200"); // 1,000 + 200 + 600 + 100 + 300

    // Going down to 2 parcels drops the third; coming back up shows what was typed in it.
    await form(page).getByTestId("parcel-count").fill("2");
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId("total")).toHaveText("¥1,900");
    await form(page).getByTestId("parcel-count").fill("3");
    await expect(form(page).getByLabel(/Delivery fee\) 3$/)).toHaveValue("300");
    await expect(page.getByTestId("total")).toHaveText("¥2,200");

    // Changing a parcel back to Normal takes its additional fee away.
    await form(page).getByLabel(/Type\) 1$/).selectOption({ label: "ทั่วไป (Normal)" });
    await expect(form(page).getByLabel(/Additional fee\) 1$/)).toHaveCount(0);
    await expect(page.getByTestId("total")).toHaveText("¥1,600");
    await form(page).getByLabel(/Type\) 1$/).selectOption({ label: "แช่เย็น (Cool)" });
    await expect(form(page).getByLabel(/Additional fee\) 1$/)).toHaveValue("");
    await form(page).getByLabel(/Additional fee\) 1$/).fill("50");
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    expect(await sql("select position, kind, delivery_fee, extra_fee from sale_parcels order by position")).toEqual([
      { position: 1, kind: "cool", delivery_fee: 200, extra_fee: 50 },
      { position: 2, kind: "normal", delivery_fee: 100, extra_fee: null },
      { position: 3, kind: "normal", delivery_fee: 300, extra_fee: null },
    ]);
    expect(await sql("select 1 from sale_fees")).toHaveLength(0);
  });

  test("at most 20 parcels: 21 is refused with a message and makes no rows", async ({ page }) => {
    await startDelivery(page);
    await form(page).getByTestId("parcel-count").fill("20");
    await expect(rows(page)).toHaveCount(20);
    await form(page).getByTestId("parcel-count").fill("21");
    await expect(rows(page)).toHaveCount(0);
    await expect(form(page).getByText("Enter a whole number from 1 to 20")).toBeVisible();
    await expect(pay(page)).toBeDisabled();
    await form(page).getByTestId("parcel-count").fill("0");
    await expect(form(page).getByText("Enter a whole number from 1 to 20")).toBeVisible();
    await form(page).getByTestId("parcel-count").fill("1");
    await expect(rows(page)).toHaveCount(1);
    await expect(form(page).getByText("Enter a whole number from 1 to 20")).toHaveCount(0);
  });

  test("the A4 delivery note lists the parcels by type with merged rows, as in the owner's sketch", async ({ page }) => {
    await startDelivery(page);
    await fillParcels(page, [
      { fee: 200, kind: "freeze", extra: 600 },
      { fee: 100, kind: "freeze", extra: 300 },
      { fee: 300 },
      { fee: 600 },
      { fee: 600 },
      { fee: 150, kind: "cool", extra: 400 },
    ]);
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const [sale] = await sql<{ id: string }>("select id from sales");
    await page.goto(`/sales/${sale.id}?view=note`);

    const parcels = page.getByTestId("delivery-note").getByTestId("parcels");
    await expect(parcels.getByTestId("parcel-total")).toHaveText("配送情報　発送個数 6個");
    await expect(parcels.getByTestId("parcel-group-freeze")).toContainText("① 冷凍（2個）");
    await expect(parcels.getByTestId("parcel-group-cool")).toContainText("② 冷蔵（1個）");
    await expect(parcels.getByTestId("parcel-group-normal")).toContainText("③ 常温（3個）");
    // Freeze: Option 1 (600) with its delivery fee (200), then Option 2 (300) with 100.
    const options = parcels.getByTestId("parcel-option");
    await expect(options.nth(0)).toContainText("オプション 1");
    await expect(options.nth(0)).toContainText("600");
    await expect(options.nth(1)).toContainText("オプション 2");
    await expect(options.nth(1)).toContainText("300");
    // Normal: the same fee is one row with a count: 送料 2, 2 x 600 = 1,200.
    const fees = parcels.getByTestId("parcel-fee");
    await expect(fees).toHaveCount(5);
    await expect(fees.nth(3)).toContainText("送料 1");
    await expect(fees.nth(3)).toContainText("300");
    await expect(fees.nth(4)).toContainText("送料 2");
    await expect(fees.nth(4)).toContainText("1,200");
    await expect(parcels).not.toContainText("¥");
    // The narrow receipt has the parcels too.
    await page.goto(`/sales/${sale.id}`);
    await expect(page.getByTestId("receipt").getByTestId("parcel-total")).toHaveText("配送情報　発送個数 6個");
  });

  test("an Admin edits the parcels of a COD order; an older order's shipping and cool charges show as one parcel to check", async ({ page }) => {
    await addProduct({ sku: "FOOD", price: 1000, stock: 20, taxPercentage: 8 });
    await loginAs(page, "admin");
    await page.goto("/pos");
    await searchBox(page).fill("FOOD");
    await searchBox(page).press("Enter");
    await page.getByRole("radio", { name: /Home delivery/ }).click();
    await form(page).getByLabel(/Recipient name/).fill("Taro");
    await form(page).getByLabel(/Postal code/).fill("2900051");
    await form(page).getByLabel(/Address/).fill("Ichihara 1-1");
    await page.getByRole("radio", { name: /Cash on delivery/ }).click();
    await fillParcels(page, [{ fee: 300, kind: "cool", extra: 100 }]);
    await pay(page).click();
    await expect(page.getByTestId("receipt-number")).toBeVisible();
    const [sale] = await sql<{ id: string }>("select id from sales");

    await page.goto(`/sales/${sale.id}/edit`);
    await expect(form(page).getByTestId("parcel-count")).toHaveValue("1");
    await expect(form(page).getByLabel(/Delivery fee\) 1$/)).toHaveValue("300");
    await expect(form(page).getByLabel(/Additional fee\) 1$/)).toHaveValue("100");
    await expect(page.getByTestId("legacy-parcel")).toHaveCount(0);
    await form(page).getByTestId("parcel-count").fill("2");
    await form(page).getByLabel(/Delivery fee\) 2$/).fill("500");
    await expect(page.getByTestId("total")).toHaveText("¥1,900");
    await button(page, "Save changes").click();
    await expect(page.getByTestId("edit-saved")).toContainText("¥1,900");
    expect(await sql("select kind, delivery_fee, extra_fee from sale_parcels order by position")).toEqual([
      { kind: "cool", delivery_fee: 300, extra_fee: 100 }, { kind: "normal", delivery_fee: 500, extra_fee: null },
    ]);
  });
});
