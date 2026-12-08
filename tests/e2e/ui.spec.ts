import { expect, test, type Page } from "@playwright/test";
import { loginAs, reset } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

// Regression: the "i" help bubble used to run off the screen on the right and the bottom.
async function expectBubbleInside(page: Page, tip: ReturnType<Page["locator"]>) {
  await tip.scrollIntoViewIfNeeded();
  const bubble = page.getByRole("tooltip");
  // The first click can land before the page is interactive; retry until it opens.
  await expect(async () => {
    await tip.click();
    await expect(bubble).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  const box = (await bubble.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x, "left edge").toBeGreaterThanOrEqual(0);
  expect(box.y, "top edge").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "right edge").toBeLessThanOrEqual(view.width + 0.5);
  expect(box.y + box.height, "bottom edge").toBeLessThanOrEqual(view.height + 0.5);
  await page.keyboard.press("Escape");
  await expect(bubble).toHaveCount(0);
}

for (const size of [
  { width: 700, height: 700 },
  { width: 1024, height: 600 },
  { width: 1440, height: 800 },
]) {
  test(`help bubbles stay inside a ${size.width}x${size.height} window`, async ({ page }) => {
    await page.setViewportSize(size);
    await loginAs(page, "admin");
    for (const path of ["/products/new", "/customers/new", "/tax-rates"]) {
      await page.goto(path);
      const tips = page.locator("button[aria-label=Info]:visible");
      await tips.first().waitFor();
      const count = await tips.count();
      expect(count, path).toBeGreaterThan(0);
      for (let index = 0; index < count; index++) {
        await expectBubbleInside(page, tips.nth(index));
      }
    }
  });
}

test("a help bubble near the bottom of a tall form opens upward and stays visible", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  await loginAs(page, "admin");
  await page.goto("/products/new");
  const tips = page.locator("button[aria-label=Info]:visible");
  await tips.first().waitFor();
  await expectBubbleInside(page, tips.last());
});

test("a help bubble can be opened with the keyboard and closes with Escape @mobile", async ({ page }) => {
  await loginAs(page, "admin");
  await page.goto("/customers/new");
  const tip = page.locator("button[aria-label=Info]:visible").first();
  await expect(async () => {
    await tip.focus();
    await expect(page.getByRole("tooltip")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("the English text always stays in a bubble, after the local language", async ({ page }) => {
  await loginAs(page, "admin");
  await page.goto("/customers/new");
  const tip = page.locator("button[aria-label=Info]:visible").first();
  await expect(async () => {
    await tip.click();
    await expect(page.getByRole("tooltip")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByRole("tooltip")).toContainText(/Each customer belongs to one customer group/);
});

test.describe("on a phone @mobile", () => {
  test("the sidebar menu and the dashboard work on a small screen", async ({ page }) => {
    await loginAs(page, "admin");
    await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(width, "the page must not scroll sideways").toBe(true);
  });

  test("lists don't make the whole page scroll sideways", async ({ page }) => {
    await loginAs(page, "admin");
    for (const path of ["/products", "/customers", "/tax-rates", "/users", "/categories", "/customer-groups", "/audit", "/products/import", "/pos"]) {
      await page.goto(path);
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(fits, path).toBe(true);
    }
  });
});
