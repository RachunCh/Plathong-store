import { expect, test, type Page } from "@playwright/test";
import { addProduct, addUser, button, link, login, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const rows = (page: Page) => page.locator("tbody tr:visible:not([data-testid=more-rows])");
const marker = (page: Page) => page.locator("tr[data-testid=more-rows]:visible");
const row = (page: Page, text: string | RegExp) => rows(page).filter({ hasText: text });

async function scrollUntil(page: Page, count: number) {
  await expect(async () => {
    await rows(page).last().scrollIntoViewIfNeeded();
    expect(await rows(page).count()).toBeGreaterThanOrEqual(count);
  }).toPass({ timeout: 15_000 });
}

test.describe("what the log records", () => {
  test("a failed sign-in and a product being added show up, newest first; successful sign-ins do not", async ({ page, browser }) => {
    // A failed sign-in by someone who is not signed in (the typed password must never appear).
    const stranger = await (await browser.newContext()).newPage();
    await stranger.goto("/login");
    await stranger.locator("#email:visible").fill("mallory@evil.test");
    await stranger.locator("#password:visible").fill("super-secret-guess-1");
    await stranger.getByRole("button", { name: /Log in/ }).click();
    await expect(stranger.getByText(/Incorrect email or password/)).toBeVisible();

    await loginAs(page, "owner", { name: "Somchai Admin" });
    await page.goto("/products/new");
    await page.locator('input[name="sku"]:visible').fill("AUD-1");
    await page.locator('input[name="nameTh"]:visible').fill("ทดสอบ");
    await page.locator('input[name="nameJa"]:visible').fill("テスト");
    await page.locator('input[name="standardPrice"]:visible').fill("150");
    await page.locator('input[name="costPrice"]:visible').fill("90");
    await button(page, "Add product").click();
    await expect(page).toHaveURL(/saved=created/);

    await page.goto("/audit");
    await expect(rows(page).first()).toBeVisible();
    const texts = await rows(page).locator("td:nth-child(3) p.font-semibold").allInnerTexts();
    expect(texts.map((t) => t.replace(/.*\(|\)$/g, ""))).toEqual(
      expect.arrayContaining(["Added a product", "Failed sign-in"]),
    );
    expect(texts.some((t) => t.includes("Signed in") || t.includes("Signed out"))).toBe(false);

    await expect(row(page, "Added a product")).toContainText("AUD-1");
    await expect(row(page, "Added a product")).toContainText("Somchai Admin");
    await expect(row(page, "Failed sign-in")).toContainText("mallory@evil.test");
    expect(await page.content()).not.toContain("super-secret-guess-1");
    expect(await page.content()).not.toContain("test-password-1234");
  });

  test("Details opens the before/after values and the IP address", async ({ page }) => {
    const admin = await loginAs(page, "owner");
    await sql(
      `insert into audit_logs (actor_id, action, entity_type, before_data, after_data, ip_address, user_agent)
       values ($1::uuid, 'product.price_update', 'product', '{"sku":"P-9","standardPrice":100}', '{"sku":"P-9","standardPrice":120}', '203.0.113.7', 'TestBrowser/1.0')`,
      [admin.id],
    );
    await page.goto("/audit");
    const entry = row(page, "Changed product prices");
    await expect(entry).toContainText("P-9");
    await entry.getByText(/Details/).click();
    const detail = entry.locator("details");
    await expect(detail).toContainText("Standard price");
    await expect(detail.getByRole("row", { name: /Standard price/ })).toContainText("100");
    await expect(detail.getByRole("row", { name: /Standard price/ })).toContainText("120");
    await expect(detail).toContainText("203.0.113.7");
    await expect(detail).toContainText("TestBrowser/1.0");
  });

  test("a secret that was ever put in the data is never shown", async ({ page }) => {
    await loginAs(page, "owner");
    await sql(
      `insert into audit_logs (action, entity_type, after_data) values ('user.update', 'user', '{"displayName":"Ann","password":"leaky-password-777","token":"leaky-token-888"}')`,
    );
    await page.goto("/audit");
    await row(page, "Edited a user").getByText(/Details/).click();
    const content = await page.content();
    expect(content).not.toContain("leaky-password-777");
    expect(content).not.toContain("leaky-token-888");
    await expect(row(page, "Edited a user")).toContainText("Ann");
  });
});

test.describe("finding entries", () => {
  async function seed() {
    const ann = await addUser({ email: "ann@x.test", name: "Ann Owner", role: "owner" });
    const bob = await addUser({ email: "bob@x.test", name: "Bob Staff", role: "staff" });
    await sql(
      `insert into audit_logs (actor_id, action, entity_type, after_data, created_at) values
        ($1::uuid, 'product.create', 'product', '{"sku":"FIND-ME"}', '2026-12-04T15:00:00Z'),
        ($2::uuid, 'customer.create', 'customer', '{"name":"Hanako"}', '2026-12-05T03:00:00Z'),
        (null, 'auth.login_failed', 'auth', '{"email":"nobody@x.test"}', '2026-12-06T03:00:00Z')`,
      [ann.id, bob.id],
    );
    return ann;
  }

  test("by area, person, date and search text", async ({ page }) => {
    const ann = await seed();
    await login(page, ann.email, ann.password);
    // The sign-in just made is today; use the filters on the seeded entries.
    await page.goto("/audit?area=product");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("FIND-ME");

    await page.goto("/audit?q=hanako");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Bob Staff");

    await page.goto("/audit?actor=none&area=auth");
    await expect(rows(page).first()).toContainText("nobody@x.test");

    // 2026-12-05 in Tokyo starts at 2026-12-04T15:00Z, so the product entry (00:00) and the
    // customer entry (12:00) are both on the 5th; the failed sign-in is on the 6th.
    await page.goto("/audit?from=2026-12-05&to=2026-12-05");
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).filter({ hasText: "FIND-ME" })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: "Hanako" })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: "nobody@x.test" })).toHaveCount(0);
  });

  test("the filter form works and Clear resets it", async ({ page }) => {
    const ann = await seed();
    await login(page, ann.email, ann.password);
    await page.goto("/audit");
    await page.locator("#area:visible").selectOption("customer");
    await button(page, "Filter").click();
    await expect(page).toHaveURL(/area=customer/);
    await expect(rows(page)).toHaveCount(1);
    await link(page, "Clear").click();
    await expect(page).toHaveURL(/\/audit$/);
    expect(await rows(page).count()).toBeGreaterThan(1);
  });

  test("shows a message when nothing matches, and odd filter values don't break the page", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/audit?q=zzzzzz-not-there");
    await expect(page.getByText("(No entries found)")).toBeVisible();
    for (const query of ["?area=nope", "?actor=%27%3B--", "?from=2026-99-99", "?q=%25", "?to=garbage&from=x"]) {
      await page.goto(`/audit${query}`);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await expect(page.getByText(/Application error|Internal Server Error/)).toHaveCount(0);
    }
  });
});

test.describe("a long log", () => {
  test("loads more while scrolling, newest first, nothing repeated", async ({ page }) => {
    await loginAs(page, "owner");
    await sql(
      `insert into audit_logs (action, entity_type, after_data, created_at)
       select 'product.update', 'product', jsonb_build_object('sku', 'LONG-' || lpad(g::text, 3, '0')), now() - make_interval(mins => g)
       from generate_series(1, 100) g`,
    );
    await page.goto("/audit?q=LONG-");
    await expect(rows(page)).toHaveCount(30);
    await expect(marker(page)).toBeAttached();
    await scrollUntil(page, 100);
    await expect(rows(page)).toHaveCount(100);
    await expect(marker(page)).toHaveCount(0);
    const subjects = await rows(page).locator("td:nth-child(3) p.font-mono").allInnerTexts();
    expect(subjects).toEqual(Array.from({ length: 100 }, (_, i) => `LONG-${String(i + 1).padStart(3, "0")}`));
  });
});

test.describe("who can see it", () => {
  test("Admins don't get the audit log by default, and the Owner can give it back on the Roles screen", async ({ page }) => {
    await loginAs(page, "admin");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: /Audit Log/ })).toHaveCount(0);
    await page.goto("/audit");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.locator("#area")).toHaveCount(0);
    expect(await page.content()).not.toContain("Failed sign-in");

    // The Owner decides: tick it for Admin on the Roles screen.
    await page.context().clearCookies();
    await loginAs(page, "owner");
    await page.goto("/roles");
    const adminBox = page.getByRole("checkbox", { name: "Admin: View the audit log" });
    await expect(adminBox).not.toBeChecked();
    await adminBox.check();
    await page.getByRole("button", { name: /\(Save\)/ }).click();
    await expect(page).toHaveURL(/saved=updated/);

    await page.context().clearCookies();
    await loginAs(page, "admin", { email: "second-admin@x.test" });
    await expect(nav.getByRole("link", { name: /\(Audit Log\)/ })).toBeVisible();
    await page.goto("/audit");
    await expect(page.locator("#area")).toBeVisible();
  });

  test("the Owner has the menu item and the page", async ({ page }) => {
    await loginAs(page, "owner");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: /\(Audit Log\)/ })).toBeVisible();
    await expect(nav.getByText("Soon")).toHaveCount(0);
    await nav.getByRole("link", { name: /\(Audit Log\)/ }).click();
    await expect(page).toHaveURL(/\/audit/);
  });

  test("Staff have no menu item and the page says there is no permission", async ({ page }) => {
    await addProduct({ sku: "S-1" });
    await loginAs(page, "staff");
    await expect(page.getByRole("navigation", { name: "Main" }).getByText(/Audit Log/)).toHaveCount(0);
    await page.goto("/audit");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
    await expect(page.locator("#area")).toHaveCount(0);
  });

  test("not signed in: sent to the login page", async ({ page }) => {
    await page.goto("/audit");
    await expect(page).toHaveURL(/\/login/);
  });

  test("the log is read-only: there is nothing on the page that edits or deletes", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/audit");
    await expect(page.getByRole("button", { name: /Delete|Edit|Save/ })).toHaveCount(0);
  });
});
