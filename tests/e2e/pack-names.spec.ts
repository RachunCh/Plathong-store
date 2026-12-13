import { expect, test, type Page } from "@playwright/test";
import { button, expectMessage, link, loginAs, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const names = async () => (await sql<{ name_th: string }>("select name_th from pack_names order by sort_order, name_th")).map((r) => r.name_th);
const toggle = (page: Page) => page.getByRole("switch");
const handle = (page: Page, row: number) => page.locator("tbody tr:visible").nth(row).getByRole("button", { name: /Drag to reorder/ });

test.describe("the Pack Names screen", () => {
  test("starts with Pack, Box, Bag, Dozen, Case and Set; a name can be added, renamed and deactivated; a duplicate is refused", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/pack-names");
    await expect(page.locator("tbody tr:visible")).toHaveCount(6);
    expect(await names()).toEqual(["แพ็ค", "กล่อง", "ถุง", "โหล", "ลัง", "ชุด"]);

    await page.getByRole("link", { name: /Add pack name/ }).click();
    await page.locator('input[name="nameTh"]').fill("กระสอบ");
    await page.locator('input[name="nameJa"]').fill("麻袋");
    await button(page, "Add pack name").click();
    await expect(page).toHaveURL(/\/pack-names\?saved=created/);
    await expect(page.getByRole("row", { name: /กระสอบ/ })).toBeVisible();
    expect((await names()).at(-1)).toBe("กระสอบ"); // a new name goes to the end

    await page.goto("/pack-names/new");
    await page.locator('input[name="nameTh"]').fill("กล่อง");
    await page.locator('input[name="nameJa"]').fill("別の名前");
    await button(page, "Add pack name").click();
    await expectMessage(page, "This name already exists");

    await page.goto("/pack-names");
    await link(page, "Edit").last().click();
    await page.locator('input[name="nameJa"]').fill("ずた袋");
    await toggle(page).click();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    const [saved] = await sql<{ name_ja: string; is_active: boolean }>("select name_ja, is_active from pack_names where name_th = 'กระสอบ'");
    expect(saved).toEqual({ name_ja: "ずた袋", is_active: false });
    expect(await sql("select action from audit_logs where action in ('pack_name.create', 'pack_name.update') order by created_at")).toHaveLength(2);
  });

  test("a row is moved with the keyboard and the order is saved and audited", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/pack-names");
    await expect(handle(page, 0)).toBeVisible();
    await handle(page, 0).focus();
    for (const key of ["Space", "ArrowDown", "Space"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(200);
    }
    await expectMessage(page, "Saved");
    expect((await names()).slice(0, 2)).toEqual(["กล่อง", "แพ็ค"]);
    expect(await sql("select action from audit_logs where action = 'pack_name.reorder'")).toHaveLength(1);
  });

  test("Staff can't open it", async ({ page }) => {
    await loginAs(page, "staff");
    await page.goto("/pack-names");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Drag to reorder/ })).toHaveCount(0);
  });
});
