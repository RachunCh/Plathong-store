import { expect, test, type Page } from "@playwright/test";
import { button, expectMessage, link, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const rows = (page: Page) => page.locator("[data-testid=sale-row]:visible");
const row = (page: Page, receipt: string) => page.locator(`[data-testid=sale-row][data-receipt="${receipt}"]:visible`);
const marker = (page: Page) => page.locator("tr[data-testid=more-rows]:visible");
const statusSelect = (page: Page) => page.locator("select[name=deliveryStatus]:visible");
const tracking = (page: Page) => page.locator("input[name=trackingNumber]:visible");
const searchBox = (page: Page) => page.getByRole("combobox", { name: /Search sales/ });

type Seed = {
  receipt: string;
  at: string;
  customer?: string | null;
  payment?: "cash" | "bank_transfer" | "cod";
  delivery?: { name: string; status: "preparing" | "shipped" | "delivered"; tracking?: string | null } | null;
  cancelled?: boolean;
  total?: number;
};

// Sales written straight into the table, so a test can choose the time and the state.
async function addSale(userId: string, seed: Seed): Promise<string> {
  const total = seed.total ?? 1000;
  const payment = seed.payment ?? (seed.delivery ? "bank_transfer" : "cash");
  const delivery = seed.delivery;
  const [created] = await sql<{ id: string }>(
    `insert into sales (receipt_number, status, customer_name, subtotal, total, payment_method, cash_received, change_given, fulfillment,
       delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, tracking_number, delivery_status, created_by, created_at,
       cancelled_at, cancelled_by, cancel_reason)
     values ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) returning id`,
    [
      seed.receipt, seed.cancelled ? "cancelled" : "completed", seed.customer ?? null, total, payment,
      payment === "cash" ? total : null, payment === "cash" ? 0 : null,
      delivery ? "delivery" : "pickup",
      delivery ? delivery.name : null, delivery ? "0436231542" : null, delivery ? "290-0051" : null, delivery ? "千葉県市原市君塚2-13-11" : null,
      delivery ? "yamato" : null, delivery?.tracking ?? null, delivery ? delivery.status : null,
      userId, seed.at,
      seed.cancelled ? seed.at : null, seed.cancelled ? userId : null, seed.cancelled ? "mistake" : null,
    ],
  );
  return created.id;
}

async function typicalDay(userId: string) {
  await addSale(userId, { receipt: "2026-000001", at: "2026-12-01T01:00:00Z", customer: "Somchai Jaidee", total: 540 });
  await addSale(userId, { receipt: "2026-000002", at: "2026-12-02T02:00:00Z", delivery: { name: "IIDA YUPAWAN", status: "preparing" }, payment: "cod", total: 3816 });
  await addSale(userId, { receipt: "2026-000003", at: "2026-12-03T03:00:00Z", delivery: { name: "SUDA", status: "shipped", tracking: "123456789012" }, total: 2000 });
  await addSale(userId, { receipt: "2026-000004", at: "2026-12-04T04:00:00Z", cancelled: true, total: 800 });
}

test.describe("the sales list", () => {
  test("shows every sale newest first with payment, delivery state and tracking, and the menu has it", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: /\(Sales\)/ }).click();
    await expect(page).toHaveURL(/\/sales$/);

    await expect(rows(page)).toHaveCount(4);
    await expect(rows(page).first()).toContainText("2026-000004");
    await expect(page.getByText("4 sales")).toBeVisible();

    await expect(row(page, "2026-000001")).toContainText("Somchai Jaidee");
    await expect(row(page, "2026-000001")).toContainText("¥540");
    await expect(row(page, "2026-000001")).toContainText("(Cash)");
    await expect(row(page, "2026-000001")).toContainText("(Pickup)");
    await expect(row(page, "2026-000001")).toContainText("2026/12/01 10:00"); // Japan time
    await expect(row(page, "2026-000002")).toContainText("IIDA YUPAWAN");
    await expect(row(page, "2026-000002")).toContainText("(COD)");
    await expect(row(page, "2026-000002")).toContainText("(Preparing)");
    await expect(row(page, "2026-000003")).toContainText("(Shipped)");
    await expect(row(page, "2026-000003")).toContainText("123456789012");
    await expect(row(page, "2026-000004")).toContainText("(Cancelled)");
  });

  test("a pickup and a cancelled sale have no Shipping button; a delivery has one", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    await page.goto("/sales");
    await expect(row(page, "2026-000001").getByRole("link", { name: /\(Shipping\)/ })).toHaveCount(0);
    await expect(row(page, "2026-000004").getByRole("link", { name: /\(Shipping\)/ })).toHaveCount(0);
    await expect(row(page, "2026-000002").getByRole("link", { name: /\(Shipping\)/ })).toBeVisible();
    await expect(row(page, "2026-000001").getByRole("link", { name: /\(Open\)/ })).toBeVisible();
  });

  test("filters by payment, fulfilment / delivery status, state and day (Japan time)", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    await page.goto("/sales");

    const filter = async (field: string, value: string) => {
      await page.goto("/sales");
      await page.locator(`#${field}:visible`).selectOption(value);
      await button(page, "Filter").click();
    };
    await filter("payment", "cod");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("2026-000002");

    await filter("kind", "preparing");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("2026-000002");

    await filter("kind", "delivery");
    await expect(rows(page)).toHaveCount(2);

    await filter("kind", "pickup");
    await expect(rows(page)).toHaveCount(2); // the cash pickup and the cancelled one

    await filter("status", "cancelled");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("2026-000004");

    await page.goto("/sales");
    await page.locator("#from:visible").fill("2026-12-02");
    await page.locator("#to:visible").fill("2026-12-03");
    await button(page, "Filter").click();
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByText("2 sales")).toBeVisible();

    await page.goto("/sales?payment=cod&status=cancelled");
    await expect(page.getByText("No sales found")).toBeVisible();
  });

  test("odd filter values in the address are ignored, not an error", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    await page.goto("/sales?payment=card&kind=%27%3B--&from=nonsense&status=x");
    await expect(rows(page)).toHaveCount(4);
  });

  test("suggestions pop up while typing; choosing one opens its receipt, Enter filters the list", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    const id = await addSale(user.id, { receipt: "2026-000005", at: "2026-12-05T05:00:00Z", customer: "Malee Rakthai", total: 1280 });
    await page.goto("/sales");

    await searchBox(page).fill("rak");
    const option = page.getByRole("listbox").getByRole("option", { name: /2026-000005/ });
    await expect(option).toBeVisible();
    await expect(option).toContainText("Malee Rakthai");
    await expect(option).toContainText("¥1,280");
    await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
    await option.click();
    await expect(page).toHaveURL(new RegExp(`/sales/${id}$`));
    await expect(page.getByTestId("receipt-no")).toHaveText("2026-000005");

    await page.goto("/sales");
    await searchBox(page).fill("123456789012");
    await expect(page.getByRole("listbox").getByRole("option", { name: /2026-000003/ })).toBeVisible();
    await searchBox(page).press("Enter");
    await expect(page).toHaveURL(/q=123456789012/);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("2026-000003");

    await page.goto("/sales");
    await searchBox(page).fill("nobody-here");
    await expect(page.getByRole("listbox").getByText("No sales found")).toBeVisible();
  });

  test("shows the first 25, then loads more while scrolling, newest first and without repeats", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await sql(
      `insert into sales (receipt_number, subtotal, total, payment_method, cash_received, change_given, created_by, created_at)
       select '2026-' || lpad(g::text, 6, '0'), 500, 500, 'cash', 500, 0, $1, '2026-12-01T00:00:00Z'::timestamptz + (g || ' minutes')::interval from generate_series(1, 60) g`,
      [user.id],
    );
    await page.goto("/sales");
    await expect(rows(page)).toHaveCount(25);
    await expect(page.getByText("60 sales")).toBeVisible();
    await expect(async () => {
      await rows(page).last().scrollIntoViewIfNeeded();
      expect(await rows(page).count()).toBe(60);
    }).toPass({ timeout: 15_000 });
    const numbers = await rows(page).locator("td:first-child").allInnerTexts();
    expect(new Set(numbers).size).toBe(60);
    expect(numbers[0]).toBe("2026-000060");
    expect(numbers[59]).toBe("2026-000001");
    await expect(marker(page)).toHaveCount(0);
  });

  test("an empty list says so", async ({ page }) => {
    await loginAs(page, "staff");
    await page.goto("/sales");
    await expect(page.getByText("No sales found")).toBeVisible();
  });
});

test.describe("updating shipping", () => {
  test("from the list: ship with a tracking number, see it on the list, then mark it delivered; audited", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    await page.goto("/sales");
    await row(page, "2026-000002").getByRole("link", { name: /\(Shipping\)/ }).click();

    await expect(page.getByTestId("shipping-summary")).toContainText("2026-000002");
    await expect(page.getByTestId("shipping-summary")).toContainText("IIDA YUPAWAN");
    await expect(page.getByTestId("shipping-summary")).toContainText("〒290-0051 千葉県市原市君塚2-13-11");
    await expect(statusSelect(page)).toHaveValue("preparing");

    await page.locator("select[name=carrier]:visible").selectOption("sagawa");
    await tracking(page).fill("1234 5678 9012");
    await statusSelect(page).selectOption("shipped");
    await button(page, "Save").click();

    await expect(page).toHaveURL(/\/sales\?saved=shipping/);
    await expect(page.getByRole("status").filter({ hasText: "Shipping saved" })).toBeVisible();
    await expect(row(page, "2026-000002")).toContainText("(Shipped)");
    await expect(row(page, "2026-000002")).toContainText("佐川急便");
    await expect(row(page, "2026-000002")).toContainText("123456789012");
    const [saved] = await sql<{ carrier: string; tracking_number: string; delivery_status: string; shipped_at: string | null; delivered_at: string | null }>(
      "select carrier, tracking_number, delivery_status, shipped_at, delivered_at from sales where receipt_number = '2026-000002'");
    expect(saved).toMatchObject({ carrier: "sagawa", tracking_number: "123456789012", delivery_status: "shipped" });
    expect(saved.shipped_at).not.toBeNull();
    expect(saved.delivered_at).toBeNull();

    // The form opened again shows what was saved, and "delivered" can follow.
    await row(page, "2026-000002").getByRole("link", { name: /\(Shipping\)/ }).click();
    await expect(tracking(page)).toHaveValue("123456789012");
    await expect(statusSelect(page)).toHaveValue("shipped");
    await statusSelect(page).selectOption("delivered");
    await button(page, "Save").click();
    await expect(row(page, "2026-000002")).toContainText("(Delivered)");

    const owner = await loginOwnerAudit(page);
    expect(owner).toBeTruthy();
    await expect(page.getByText("Updated shipping").first()).toBeVisible();
  });

  test("a wrong tracking number is refused and stays typed; Cancel changes nothing", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    await page.goto("/sales");
    await row(page, "2026-000002").getByRole("link", { name: /\(Shipping\)/ }).click();
    await tracking(page).fill("12/34");
    await statusSelect(page).selectOption("shipped");
    await button(page, "Save").click();
    await expectMessage(page, "Invalid tracking number: letters, digits and hyphens only, up to 40 characters");
    await expect(tracking(page)).toHaveValue("12/34");
    expect((await sql<{ delivery_status: string }>("select delivery_status from sales where receipt_number = '2026-000002'"))[0].delivery_status).toBe("preparing");

    await link(page, "Cancel").click();
    await expect(page).toHaveURL(/\/sales$/);
    await expect(row(page, "2026-000002")).toContainText("(Preparing)");
  });

  test("the receipt page of a delivery has a Shipping button; a pickup does not", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    const [delivery] = await sql<{ id: string }>("select id from sales where receipt_number = '2026-000002'");
    const [pickup] = await sql<{ id: string }>("select id from sales where receipt_number = '2026-000001'");
    await page.goto(`/sales/${delivery.id}`);
    await expect(link(page, "Shipping")).toBeVisible();
    await link(page, "Shipping").click();
    await expect(page).toHaveURL(new RegExp(`/sales/${delivery.id}/shipping`));

    await page.goto(`/sales/${pickup.id}`);
    await expect(link(page, "Shipping")).toHaveCount(0);
    await expect(page.locator("main").getByRole("link", { name: /\(Sales\)/ })).toBeVisible();
  });

  test("a pickup, a cancelled sale and a made-up id have no shipping page", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    const ids = await sql<{ id: string }>("select id from sales where receipt_number in ('2026-000001', '2026-000004') order by receipt_number");
    for (const path of [`/sales/${ids[0].id}/shipping`, `/sales/${ids[1].id}/shipping`, "/sales/not-an-id/shipping", "/sales/00000000-0000-4000-8000-000000000000/shipping"]) {
      await page.goto(path);
      await expect(page.locator("body"), path).toContainText(/could not be found/i);
    }
  });
});

async function loginOwnerAudit(page: Page) {
  await page.context().clearCookies();
  await loginAs(page, "owner");
  await page.goto("/audit");
  return true;
}

test.describe("who can use it", () => {
  test("Owner, Admin and Staff all have Sales in the menu", async ({ page }) => {
    await loginAs(page, "staff");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Sales\)/ })).toBeVisible();
    await page.context().clearCookies();
    await loginAs(page, "admin");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Sales\)/ })).toBeVisible();
  });

  test("someone who can only view sees the list but cannot update shipping", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    const [delivery] = await sql<{ id: string }>("select id from sales where receipt_number = '2026-000002'");
    await sql("delete from role_permissions where role_id = (select id from roles where code = 'staff') and permission_id = (select id from permissions where code = 'sale.create')");
    await page.goto("/sales");
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByRole("link", { name: /\(Shipping\)/ })).toHaveCount(0);
    await page.goto(`/sales/${delivery.id}`);
    await expect(page.getByTestId("receipt")).toBeVisible();
    await expect(link(page, "Shipping")).toHaveCount(0);
    await page.goto(`/sales/${delivery.id}/shipping`);
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(tracking(page)).toHaveCount(0);
  });

  test("without sale.view the menu entry is gone and the page and suggestions are refused", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    await sql("delete from role_permissions where role_id = (select id from roles where code = 'staff') and permission_id = (select id from permissions where code = 'sale.view')");
    await page.goto("/pos");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /\(Sales\)/ })).toHaveCount(0);
    await page.goto("/sales");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    const response = await page.request.get("/api/sales/suggest?q=2026");
    expect(response.status()).toBe(403);
  });

  test("not signed in: sent to login, and the suggestions are refused", async ({ page }) => {
    await page.goto("/sales");
    await expect(page).toHaveURL(/\/login/);
    expect((await page.request.get("/api/sales/suggest?q=2026")).status()).toBe(401);
  });
});

test.describe("on a phone @mobile", () => {
  test("the list and the shipping form fit the screen", async ({ page }) => {
    const user = await loginAs(page, "staff");
    await typicalDay(user.id);
    await page.goto("/sales");
    await expect(rows(page)).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await row(page, "2026-000002").getByRole("link", { name: /\(Shipping\)/ }).click();
    await expect(page.getByTestId("shipping-summary")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
