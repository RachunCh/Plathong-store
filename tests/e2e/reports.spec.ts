import { expect, test, type Page } from "@playwright/test";
import { addProduct, button, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });
const t = (page: Page, id: string) => page.getByTestId(id);

// Three sales, written straight into the tables so the figures are known:
//  S1  12/01 10:00 JST  cash, pickup:          0.5 kg VEG (¥200/kg, 8%, cost 120/kg) + 2 BAG (¥110, 10%, cost 60) = 320
//  S2  12/02 12:00 JST  transfer, delivery:    1 BAG + shipping 990 = 1,100
//  S3  12/02 13:00 JST  CANCELLED:             800 (counted separately, in no figure)
async function seedSales(userId: string, options: { uncosted?: string } = {}) {
  const veg = await addProduct({ sku: "VEG", nameTh: "ผักโขม", nameJa: "ほうれん草", price: 200, stock: 50, soldByWeight: true, taxPercentage: 8 });
  const bag = await addProduct({ sku: "BAG", nameTh: "ถุงผ้า", nameJa: "エコバッグ", price: 110, stock: 50, taxPercentage: 10 });
  const [t8] = await sql<{ id: string }>("select id from tax_rates where rate_percentage = 8");
  const [t10] = await sql<{ id: string }>("select id from tax_rates where rate_percentage = 10");

  const sale = async (receipt: string, at: string, total: number, payment: string, extra: { delivery?: boolean; cancelled?: boolean } = {}) =>
    (await sql<{ id: string }>(
      `insert into sales (receipt_number, status, subtotal, total, payment_method, cash_received, change_given, fulfillment, delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, delivery_status, created_by, created_at, cancelled_at, cancelled_by, cancel_reason)
       values ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning id`,
      [receipt, extra.cancelled ? "cancelled" : "completed", total, payment, payment === "cash" ? total : null, payment === "cash" ? 0 : null,
       extra.delivery ? "delivery" : "pickup", extra.delivery ? "N" : null, extra.delivery ? "0436231542" : null, extra.delivery ? "290-0051" : null, extra.delivery ? "Chiba" : null,
       extra.delivery ? "yamato" : null, extra.delivery ? "preparing" : null, userId, at,
       extra.cancelled ? at : null, extra.cancelled ? userId : null, extra.cancelled ? "mistake" : null],
    ))[0].id;
  const item = (saleId: string, productId: string, sku: string, qty: number, price: number, total: number, costIfKnown: number, taxId: string, rate: number, weight: boolean, position: number) =>
    sql(
      `insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, sold_by_weight, unit_cost, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
       values ($1,$2,$3,$3,$3,$4,$5,$6,$7,'standard',$8,$9,$10,$11)`,
      [saleId, productId, sku, qty, weight, sku === options.uncosted ? null : costIfKnown, price, total, taxId, rate, position],
    );
  const taxLine = (saleId: string, taxId: string, rate: number, taxable: number, tax: number) =>
    sql("insert into sale_tax_lines (sale_id, tax_rate_id, tax_rate_percentage, taxable_incl, tax_amount) values ($1,$2,$3,$4,$5)", [saleId, taxId, rate, taxable, tax]);

  const s1 = await sale("2026-000001", "2026-12-01T01:00:00Z", 320, "cash");
  await item(s1, veg, "VEG", 0.5, 200, 100, 120, t8.id, 8, true, 1);
  await item(s1, bag, "BAG", 2, 110, 220, 60, t10.id, 10, false, 2);
  await taxLine(s1, t8.id, 8, 100, 7);
  await taxLine(s1, t10.id, 10, 220, 20);

  const s2 = await sale("2026-000002", "2026-12-02T03:00:00Z", 1100, "bank_transfer", { delivery: true });
  await item(s2, bag, "BAG", 1, 110, 110, 60, t10.id, 10, false, 1);
  await sql("insert into sale_fees (sale_id, code, name_th, name_ja, amount, tax_rate_id, tax_rate_percentage, position) values ($1,'shipping','x','x',990,$2,10,2)", [s2, t10.id]);
  await taxLine(s2, t10.id, 10, 1100, 100);

  const s3 = await sale("2026-000003", "2026-12-02T04:00:00Z", 800, "cash", { cancelled: true });
  await item(s3, bag, "BAG", 5, 160, 800, 60, t10.id, 10, false, 1);
  await taxLine(s3, t10.id, 10, 800, 73);
}

const PERIOD = "from=2026-12-01&to=2026-12-03";

test.describe("the Sales report", () => {
  test("shows the totals, tax per rate, payments, pickup / delivery, days and top products; cancelled sales are only mentioned", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await nav(page).getByRole("link", { name: /\(Sales Report\)/ }).click();
    await expect(page).toHaveURL(/\/reports\/sales/);
    await page.goto(`/reports/sales?${PERIOD}`);

    await expect(t(page, "total")).toHaveText("¥1,420");        // 320 + 1,100
    await expect(t(page, "count")).toHaveText("2");
    await expect(t(page, "tax")).toHaveText("¥127");            // 7 + 20 + 100
    await expect(t(page, "before-tax")).toHaveText("¥1,293");
    await expect(t(page, "average")).toHaveText("¥710");
    await expect(t(page, "charges")).toHaveText("¥990");
    await expect(t(page, "cancelled-note")).toContainText("1 cancelled sales, ¥800");

    await expect(page.locator("[data-rate='10']")).toContainText("¥1,320"); // 220 + 1,100
    await expect(page.locator("[data-rate='10']")).toContainText("¥120");
    await expect(page.locator("[data-rate='8']")).toContainText("¥100");
    await expect(page.locator("[data-rate='8']")).toContainText("¥93");

    await expect(page.locator("[data-method='cash']")).toContainText("¥320");
    await expect(page.locator("[data-method='bank_transfer']")).toContainText("¥1,100");
    await expect(page.locator("[data-kind='pickup']")).toContainText("¥320");
    await expect(page.locator("[data-kind='delivery']")).toContainText("¥1,100");

    // Every day of the period is listed, the quiet one too, in Japan time.
    await expect(page.locator("[data-day]")).toHaveCount(3);
    await expect(page.locator("[data-day='2026-12-01']")).toContainText("¥320");
    await expect(page.locator("[data-day='2026-12-02']")).toContainText("¥1,100");
    await expect(page.locator("[data-day='2026-12-03']")).toContainText("¥0");

    await expect(page.locator("[data-sku='BAG']")).toContainText("¥330"); // 220 + 110 (the cancelled one is not in)
    await expect(page.locator("[data-sku='VEG']")).toContainText("0.5 kg");
    await expect(page.locator("[data-sku='VEG']")).toContainText("¥100");
    expect(await page.locator("[data-testid=products] tbody tr").count()).toBe(2);
  });

  test("a different period, an empty one, a reversed one and rubbish in the address all work", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await page.goto("/reports/sales?from=2026-12-02&to=2026-12-02");
    await expect(t(page, "total")).toHaveText("¥1,100");
    await page.goto("/reports/sales?from=2026-12-03&to=2026-12-01"); // reversed: turned around
    await expect(t(page, "total")).toHaveText("¥1,420");
    await page.goto("/reports/sales?from=2026-01-01&to=2026-01-05");
    await expect(t(page, "total")).toHaveText("¥0");
    await expect(t(page, "empty")).toContainText("No sales in this period");
    await page.goto("/reports/sales?from=nonsense&to=%27%3B--");
    await expect(t(page, "total")).toBeVisible(); // this month
    await page.goto("/reports/sales?from=2015-01-01&to=2026-12-03");
    await expect(page.getByText("showing its last 366 days")).toBeVisible();
    expect(await page.locator("[data-day]").count()).toBe(366);
  });

  test("the period can be typed in, and the shortcuts are links to the right days", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await page.goto("/reports/sales");
    await page.locator("#from").fill("2026-12-01");
    await page.locator("#to").fill("2026-12-01");
    await button(page, "Show").click();
    await expect(page).toHaveURL(/from=2026-12-01&to=2026-12-01/);
    await expect(t(page, "total")).toHaveText("¥320");

    // The shortcuts: computed in Japan time.
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
    await expect(page.locator("[data-testid=presets]:visible").getByRole("link")).toHaveCount(5);
    const hrefs = await page.locator("[data-testid=presets]:visible").getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    expect(hrefs).toHaveLength(5);
    expect(hrefs[0]).toBe(`/reports/sales?from=${today}&to=${today}`);
    expect(hrefs[3]).toBe(`/reports/sales?from=${today.slice(0, 8)}01&to=${today}`);
    await page.locator("[data-testid=presets]:visible").getByRole("link", { name: /\(Today\)/ }).click();
    await expect(page).toHaveURL(new RegExp(`from=${today}&to=${today}`));
  });

  test("the CSV has a row per day and a total row, and downloads with a sensible name", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await page.goto(`/reports/sales?${PERIOD}`);
    await expect(page.getByRole("link", { name: /\(Download CSV\)/ })).toHaveAttribute("href", `/api/reports/sales?${PERIOD}`);

    const response = await page.context().request.get(`/api/reports/sales?${PERIOD}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/csv");
    expect(response.headers()["content-disposition"]).toContain("sales-report-2026-12-01_2026-12-03.csv");
    expect(response.headers()["cache-control"]).toContain("no-store");
    const lines = (await response.text()).replace("\uFEFF", "").trim().split("\r\n");
    expect(lines).toHaveLength(5); // header, 3 days, total
    expect(lines[0]).toContain("Tax 10%");
    expect(lines[1]).toBe('"2026-12-01","1","320","0","20","7","293","320","0","0"');
    expect(lines[4]).toBe('"Total","2","1420","0","120","7","1293","320","1100","0"');
    expect(lines.join("")).not.toMatch(/cost|profit/i);
  });

  test("on a phone @mobile the page does not scroll sideways", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await page.goto(`/reports/sales?${PERIOD}`);
    await expect(t(page, "total")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe("the Profit report (Owner only)", () => {
  test("works the profit out: before tax is the real profit, tax-included next to it, per day and per product", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await nav(page).getByRole("link", { name: /\(Profit Report\)/ }).click();
    await expect(page).toHaveURL(/\/reports\/profit/);
    await page.goto(`/reports/profit?${PERIOD}`);

    // Revenue 100 + 220 + 110 = 430 (the 990 charge and the cancelled sale are not in); cost 60 + 120 + 60 = 240.
    await expect(t(page, "revenue-incl")).toHaveText("¥430");
    await expect(t(page, "cost-incl")).toHaveText("¥240");
    await expect(t(page, "profit-incl")).toHaveText("¥190");
    // Before tax: revenue 92.59 + 200 + 100 = 393 ; cost 55.56 + 109.09 + 54.55 = 219.
    await expect(t(page, "revenue-excl")).toHaveText("¥393");
    await expect(t(page, "cost-excl")).toHaveText("¥219");
    await expect(t(page, "profit-excl")).toHaveText("¥174");
    await expect(t(page, "margin")).toHaveText("44.3%");
    await expect(page.getByText("Delivery charges of ¥990 are not part of the profit")).toBeVisible();

    await expect(page.locator("[data-day='2026-12-01']")).toContainText("¥");
    await expect(page.locator("[data-sku='BAG']")).toContainText("¥136"); // before tax: sales 300 - cost 164
    await expect(page.locator("[data-sku='VEG']")).toContainText("0.5 kg");
    await expect(page.locator("[data-testid=uncovered]")).toHaveCount(0);
  });

  test("a line whose product had no cost price is not counted, and the report says so", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id, { uncosted: "VEG" });
    await page.goto(`/reports/profit?${PERIOD}`);
    await expect(t(page, "uncovered")).toContainText("1 sale lines");
    await expect(t(page, "uncovered")).toContainText("¥100");
    await expect(t(page, "revenue-incl")).toHaveText("¥330"); // without the 100 of VEG
    await expect(t(page, "cost-incl")).toHaveText("¥180");
    await expect(page.locator("[data-sku='VEG']")).toContainText("no cost");
  });

  test("an empty period shows zeros and no margin", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/reports/profit?from=2026-01-01&to=2026-01-02");
    await expect(t(page, "profit-excl")).toHaveText("¥0");
    await expect(t(page, "margin")).toHaveText("—");
    await expect(t(page, "empty")).toBeVisible();
  });

  test("nobody but the Owner: Admin and Staff have no menu entry and the page says no access, with no figures in the page", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    for (const role of ["admin", "staff"] as const) {
      await page.context().clearCookies();
      await loginAs(page, role, { email: `${role}@x.test` });
      await expect(nav(page).getByRole("link", { name: /Profit Report/ })).toHaveCount(0);
      await page.goto(`/reports/profit?${PERIOD}`);
      await expect(page.getByText("You don't have access to this page")).toBeVisible();
      const html = await page.content();
      for (const secret of ["profit-excl", "cost-excl", "¥174", "¥219", "¥240"]) expect(html, `${role}: ${secret}`).not.toContain(secret);
    }
  });

  test("even if the database were changed to give Admin the permission, the page still refuses anyone who is not an Owner", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await sql("insert into role_permissions (role_id, permission_id) select (select id from roles where code = 'admin'), id from permissions where code = 'report.profit'");
    await page.context().clearCookies();
    await loginAs(page, "admin");
    await page.goto(`/reports/profit?${PERIOD}`);
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(t(page, "profit-excl")).toHaveCount(0);
  });

  test("the Roles screen can't give it to anyone: the box is locked and unticked for Admin and Staff", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/roles");
    for (const role of ["Admin", "Staff"]) {
      const box = page.getByRole("checkbox", { name: `${role}: View the profit report (Owner only)` });
      await expect(box).toBeDisabled();
      await expect(box).not.toBeChecked();
    }
    await expect(page.getByRole("checkbox", { name: "Owner: View the profit report (Owner only)" })).toBeChecked();
  });

  test("not signed in: sent to login", async ({ page }) => {
    await page.goto("/reports/profit");
    await expect(page).toHaveURL(/\/login/);
  });

  test("on a phone @mobile the page does not scroll sideways", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);
    await page.goto(`/reports/profit?${PERIOD}`);
    await expect(t(page, "profit-excl")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe("who can see the Sales report", () => {
  test("Admin sees it by default, with no cost or profit anywhere on it; Staff don't until the Owner allows it", async ({ page }) => {
    const owner = await loginAs(page, "owner");
    await seedSales(owner.id);

    await page.context().clearCookies();
    await loginAs(page, "admin", { email: "admin@x.test" });
    await nav(page).getByRole("link", { name: /\(Sales Report\)/ }).click();
    await page.goto(`/reports/sales?${PERIOD}`);
    await expect(t(page, "total")).toHaveText("¥1,420");
    const visible = await page.locator("body").innerText();
    expect(visible).not.toMatch(/profit|cost|margin/i);

    await page.context().clearCookies();
    await loginAs(page, "staff", { email: "staff@x.test" });
    await expect(nav(page).getByRole("link", { name: /Sales Report/ })).toHaveCount(0);
    await page.goto(`/reports/sales?${PERIOD}`);
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    expect((await page.context().request.get(`/api/reports/sales?${PERIOD}`)).status()).toBe(403);

    // The Owner gives Staff the sales report on the Roles screen.
    await page.context().clearCookies();
    await loginAs(page, "owner", { email: "owner2@x.test" });
    await page.goto("/roles");
    await page.getByRole("checkbox", { name: "Staff: View the sales report" }).check();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    await page.context().clearCookies();
    await loginAs(page, "staff", { email: "staff@x.test" });
    await page.goto(`/reports/sales?${PERIOD}`);
    await expect(t(page, "total")).toHaveText("¥1,420");
    expect((await page.context().request.get(`/api/reports/sales?${PERIOD}`)).status()).toBe(200);
  });

  test("not signed in: sent to login, and the CSV answers 401", async ({ page }) => {
    await page.goto("/reports/sales");
    await expect(page).toHaveURL(/\/login/);
    expect((await page.request.get("/api/reports/sales")).status()).toBe(401);
  });
});
