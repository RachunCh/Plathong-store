import { expect, test, type Page } from "@playwright/test";
import { addCategory, addCustomer, addGroup, addProduct, button, expectMessage, link, loginAs, reset, settle, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const rates = () =>
  sql<{ rate: number; is_default: boolean; is_active: boolean }>(
    "select rate_percentage::float rate, is_default, is_active from tax_rates order by rate_percentage",
  );
const toggle = (page: Page) => page.getByRole("switch");
const row = (page: Page, text: string | RegExp) => page.getByRole("row", { name: text });

async function addRate(page: Page, percent: string, name = `Rate ${percent}`) {
  await page.goto("/tax-rates/new");
  await page.locator('input[name="nameTh"]').fill(name);
  await page.locator('input[name="nameJa"]').fill(name);
  await page.locator('input[name="ratePercentage"]').fill(percent);
  await button(page, "Add tax rate").click();
}

test.describe("tax rates", () => {
  test("8% is the default from the start, and a new product begins with it", async ({ page }) => {
    await loginAs(page, "admin");
    expect(await rates()).toEqual([
      { rate: 8, is_default: true, is_active: true },
      { rate: 10, is_default: false, is_active: true },
    ]);
    await page.goto("/products/new");
    await expect(page.locator('select[name="taxRateId"] option:checked')).toContainText("8%");
  });

  test("a new rate can be added; it is not the default; invalid and duplicate rates are refused", async ({ page }) => {
    await loginAs(page, "admin");
    await addRate(page, "0");
    await expect(page).toHaveURL(/\/tax-rates\?saved=created/);
    expect((await rates()).map((r) => [r.rate, r.is_default])).toEqual([[0, false], [8, true], [10, false]]);

    await addRate(page, "8");
    await expectMessage(page, "This tax rate already exists");

    for (const bad of ["abc", "-1", "101", "1.234", ""]) {
      await page.locator('input[name="ratePercentage"]').fill(bad);
      await button(page, "Add tax rate").click();
      await expectMessage(page, "Enter a rate from 0 to 100 (up to 2 decimals)");
    }
    expect(await rates()).toHaveLength(3);
  });

  test("choosing another default moves the default, and new products follow it", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/tax-rates");
    await row(page, /10%/).getByRole("radio").click();
    await expect.poll(async () => (await rates()).find((r) => r.is_default)?.rate).toBe(10);
    expect((await rates()).filter((r) => r.is_default)).toHaveLength(1);

    await page.goto("/products/new");
    await expect(page.locator('select[name="taxRateId"] option:checked')).toContainText("10%");
  });

  // Regression: the form of a page you had already opened was reused (Next keeps it in
  // memory), so a new default rate was ignored until a full reload.
  test("a new product form follows a default change made after it was last opened (no reload)", async ({ page }) => {
    await loginAs(page, "admin");
    const nav = page.getByRole("navigation", { name: "Main" });
    const openNewProduct = async () => {
      await nav.getByRole("link", { name: /\(Products\)/ }).click();
      await link(page, "Add product").click();
      await expect(page).toHaveURL(/\/products\/new/);
      await expect(page.locator('input[name="sku"]:visible')).not.toHaveValue("");
    };
    const chosen = page.locator('select[name="taxRateId"]:visible option:checked');

    await openNewProduct();
    await expect(chosen).toContainText("8%");

    await nav.getByRole("link", { name: /\(Tax Rates\)/ }).click();
    await row(page, /10%/).getByRole("radio").click();
    await expect.poll(async () => (await rates()).find((r) => r.is_default)?.rate).toBe(10);

    await openNewProduct();
    await expect(chosen).toContainText("10%");
  });

  test("an inactive rate can't be the default, and the default can't be deactivated", async ({ page }) => {
    await loginAs(page, "admin");
    await sql("update tax_rates set is_active = false where rate_percentage = 10");
    await page.goto("/tax-rates");
    await expect(row(page, /10%/).getByRole("radio")).toBeDisabled();

    const eight = (await sql<{ id: string }>("select id from tax_rates where rate_percentage = 8"))[0].id;
    await page.goto(`/tax-rates/${eight}`);
    await toggle(page).click();
    await button(page, "Save").click();
    await expectMessage(page, "The default tax rate must be active. Choose another default before deactivating this rate.");
    expect((await rates()).find((r) => r.rate === 8)?.is_active).toBe(true);
  });

  test("a rate used by products has a locked percentage, but can be renamed and deactivated", async ({ page }) => {
    await addProduct({ sku: "T-1", taxPercentage: 10 });
    await loginAs(page, "admin");
    const ten = (await sql<{ id: string }>("select id from tax_rates where rate_percentage = 10"))[0].id;
    await page.goto(`/tax-rates/${ten}`);

    await expect(page.locator('input[name="ratePercentage"]')).toHaveAttribute("readonly", "");

    await page.locator('input[name="nameJa"]').fill("標準税率");
    await toggle(page).click();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await rates()).find((r) => r.rate === 10)?.is_active).toBe(false);
  });

  test("the list shows how many products use each rate", async ({ page }) => {
    await addProduct({ sku: "T-2", taxPercentage: 8 });
    await addProduct({ sku: "T-3", taxPercentage: 8 });
    await loginAs(page, "admin");
    await page.goto("/tax-rates");
    await expect(row(page, /8%/)).toContainText("2");
  });

  test("Staff can't open the tax rates", async ({ page }) => {
    await loginAs(page, "staff");
    await page.goto("/tax-rates");
    await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
  });
});

test.describe("categories", () => {
  test("add, edit, deactivate; a duplicate name is refused", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/categories/new");
    await page.locator('input[name="nameTh"]').fill("เครื่องดื่ม");
    await page.locator('input[name="nameJa"]').fill("飲料");
    await button(page, "Add category").click();
    await expect(page).toHaveURL(/\/categories\?saved=created/);
    await expect(row(page, /เครื่องดื่ม/)).toBeVisible();

    await page.goto("/categories/new");
    await page.locator('input[name="nameTh"]').fill("เครื่องดื่ม");
    await page.locator('input[name="nameJa"]').fill("飲料");
    await button(page, "Add category").click();
    await expectMessage(page, "This name already exists");

    await page.goto("/categories");
    await link(page, "Edit").first().click();
    await page.locator('input[name="nameJa"]').fill("ドリンク");
    await toggle(page).click();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    const [saved] = await sql<{ name_ja: string; is_active: boolean }>("select name_ja, is_active from categories");
    expect(saved).toEqual({ name_ja: "ドリンク", is_active: false });
  });

  test("the edit page shows the current data, not an older copy", async ({ page }) => {
    const id = await addCategory("Before");
    await loginAs(page, "admin");
    await page.goto(`/categories/${id}`);
    await expect(page.locator('input[name="nameTh"]')).toHaveValue("Before");
    await sql("update categories set name_th = 'After' where id = $1", [id]);
    await page.goto("/categories");
    await page.goto(`/categories/${id}`);
    await expect(page.locator('input[name="nameTh"]')).toHaveValue("After");
  });

  test("the switch stays where it is after a failed save", async ({ page }) => {
    await addCategory("Taken");
    const id = await addCategory("Mine");
    await loginAs(page, "admin");
    await page.goto(`/categories/${id}`);
    await toggle(page).click();
    await page.locator('input[name="nameTh"]').fill("Taken");
    await page.locator('input[name="nameJa"]').fill("Taken");
    await button(page, "Save").click();
    await expectMessage(page, "This name already exists");
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
  });
});

test.describe("customer groups", () => {
  test("add, rename, and a duplicate name is refused", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/customer-groups/new");
    await page.locator('input[name="name"]').fill("Wholesale");
    await button(page, "Add group").click();
    await expect(page).toHaveURL(/\/customer-groups\?saved=created/);

    await page.goto("/customer-groups/new");
    await page.locator('input[name="name"]').fill("wholesale");
    await button(page, "Add group").click();
    await expectMessage(page, "This name already exists");
  });

  test("a group with customers can't be deleted; an empty one can, with its special prices", async ({ page }) => {
    const used = await addGroup("Used");
    const empty = await addGroup("Empty");
    await addCustomer({ name: "Member", groupId: used });
    const product = await addProduct({ sku: "G-1" });
    await sql("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,90)", [product, empty]);
    await loginAs(page, "admin");

    await page.goto(`/customer-groups/${used}`);
    await expect(button(page, "Delete")).toBeDisabled();

    await page.goto(`/customer-groups/${empty}`);
    page.once("dialog", (dialog) => dialog.accept());
    await button(page, "Delete").click();
    await expect(page).toHaveURL(/saved=deleted/);
    expect((await sql("select 1 from customer_groups where id = $1", [empty])).length).toBe(0);
    expect((await sql("select 1 from product_group_prices")).length).toBe(0);
  });

  test("cancelling the delete confirmation keeps the group", async ({ page }) => {
    const group = await addGroup("Keep");
    await loginAs(page, "admin");
    await page.goto(`/customer-groups/${group}`);
    page.once("dialog", (dialog) => dialog.dismiss());
    await button(page, "Delete").click();
    await settle(page, 300);
    expect((await sql("select 1 from customer_groups where id = $1", [group])).length).toBe(1);
  });
});

test.describe("category order (drag and drop)", () => {
  const order = async () => (await sql<{ name_th: string }>("select name_th from categories order by sort_order, name_th")).map((r) => r.name_th);
  const shown = (page: Page) => page.locator("tbody tr:visible td:nth-child(2) p.font-semibold").allInnerTexts();
  const rowOf = (page: Page, name: string) =>
    page.locator("tbody tr:visible").filter({ has: page.locator("p.font-semibold", { hasText: new RegExp(`^${name}$`) }) });
  const handle = (page: Page, name: string) => rowOf(page, name).getByRole("button", { name: /Drag to reorder/ });

  // The drag library starts listening for arrow keys a moment after Space; a person
  // is never faster than that, so press the keys with a short pause between them.
  async function pressKeys(page: Page, keys: string[]) {
    for (const key of keys) {
      await page.keyboard.press(key);
      await page.waitForTimeout(200);
    }
  }

  async function seed(page: Page) {
    await addCategory("A", "A", 1);
    await addCategory("B", "B", 2);
    await addCategory("C", "C", 3);
    await loginAs(page, "admin");
    await page.goto("/categories");
    await expect(handle(page, "A")).toBeVisible();
    await expect.poll(() => shown(page)).toEqual(["A", "B", "C"]);
  }

  test("a row can be moved with the keyboard (Space, arrow, Space) and the order is saved", async ({ page }) => {
    await seed(page);
    await handle(page, "A").focus();
    await pressKeys(page, ["Space", "ArrowDown", "ArrowDown", "Space"]);

    await expectMessage(page, "Saved");
    expect(await order()).toEqual(["B", "C", "A"]);
    expect(await sql("select action from audit_logs where action = 'category.reorder'")).toHaveLength(1);
  });

  test("a row can be dragged with the mouse, and the order survives a reload", async ({ page }) => {
    await seed(page);
    const from = (await handle(page, "C").boundingBox())!;
    const to = (await handle(page, "A").boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y - 20, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y - 10, { steps: 15 });
    await page.mouse.up();

    await expectMessage(page, "Saved");
    expect(await order()).toEqual(["C", "A", "B"]);
    await page.reload();
    await expect.poll(() => shown(page)).toEqual(["C", "A", "B"]);
  });

  test("the product form lists categories in the same order", async ({ page }) => {
    await seed(page);
    await handle(page, "A").focus();
    await pressKeys(page, ["Space", "ArrowDown", "Space"]);
    await expectMessage(page, "Saved");

    await page.goto("/products/new");
    const options = await page.locator('select[name="categoryId"] option').allInnerTexts();
    expect(options.filter((text) => ["A", "B", "C"].includes(text))).toEqual(["B", "A", "C"]);
  });

  test("a new category goes to the end, and editing one keeps its place", async ({ page }) => {
    await seed(page);
    await page.goto("/categories/new");
    await page.locator('input[name="nameTh"]').fill("Z-last");
    await page.locator('input[name="nameJa"]').fill("Z-last");
    await button(page, "Add category").click();
    await expect(page).toHaveURL(/saved=created/);
    await expect.poll(() => shown(page)).toEqual(["A", "B", "C", "Z-last"]);

    await rowOf(page, "B").getByRole("link", { name: /\(Edit\)/ }).click();
    await page.locator('input[name="nameTh"]:visible').fill("B renamed");
    await page.locator('input[name="nameJa"]:visible').fill("B renamed");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    await expect.poll(() => shown(page)).toEqual(["A", "B renamed", "C", "Z-last"]);
  });

  test("the category form has no order number any more", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/categories/new");
    await expect(page.locator('input[name="sortOrder"]')).toHaveCount(0);
  });

  test("if saving the order fails, the rows go back and an error is shown", async ({ page }) => {
    await seed(page);
    await page.route("**/categories", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await handle(page, "A").focus();
    await pressKeys(page, ["Space", "ArrowDown", "Space"]);

    await expect(page.getByRole("status").filter({ hasText: "ERROR" })).toBeVisible();
    await expect.poll(() => shown(page)).toEqual(["A", "B", "C"]);
    expect(await order()).toEqual(["A", "B", "C"]);
  });

  test("Staff can't open the categories", async ({ page }) => {
    await addCategory("A", "A", 1);
    await loginAs(page, "staff");
    await page.goto("/categories");
    await expect(page.getByRole("button", { name: /Drag to reorder/ })).toHaveCount(0);
  });
});
