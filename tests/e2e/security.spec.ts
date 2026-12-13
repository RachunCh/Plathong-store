import { expect, test } from "@playwright/test";
import { addProduct, addUser, loginAs, reset } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const PAGES = [
  "/dashboard", "/products", "/products/new", "/categories", "/customers", "/customers/new",
  "/customer-groups", "/tax-rates", "/users", "/users/new", "/change-password", "/reset-password",
];

test.describe("not signed in", () => {
  test("every back-office page sends you to the login page", async ({ page }) => {
    const id = await addProduct({ sku: "P-1" });
    for (const path of [...PAGES, `/products/${id}`, `/products/${id}/stock`]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });

  test("the APIs answer 401 and reveal nothing", async ({ request }) => {
    await addProduct({ sku: "SECRET-1", nameTh: "ลับสุดยอด" });
    for (const path of ["/api/products/suggest?q=SECRET", "/api/products/suggest-sale?q=SECRET", "/api/products/next-sku", "/api/customers/suggest?q=a"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(401);
      expect(await response.text()).not.toContain("SECRET");
    }
  });

  test("the public pages open without signing in", async ({ page }) => {
    for (const path of ["/", "/login", "/forgot-password"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page).not.toHaveURL(/\/login\?/);
    }
  });
});

test.describe("signed in as Staff", () => {
  test("the management pages say there is no permission instead of showing data", async ({ page }) => {
    await loginAs(page, "staff");
    for (const path of ["/products/new", "/categories", "/categories/new", "/customer-groups", "/tax-rates", "/tax-rates/new", "/users", "/users/new"]) {
      await page.goto(path);
      await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first(), path).toBeVisible();
    }
  });

  test("the sidebar only offers what Staff can use", async ({ page }) => {
    await loginAs(page, "staff");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: /\(Products\)/ })).toBeVisible();
    await expect(nav.getByRole("link", { name: /\(Customers\)/ })).toBeVisible();
    for (const hidden of ["Users", "Tax Rates", "Categories", "Customer Groups"]) {
      await expect(nav.getByRole("link", { name: new RegExp(`\\(${hidden}\\)`) }), hidden).toHaveCount(0);
    }
  });

  test("the APIs refuse what Staff may not do (403) but allow product search", async ({ page }) => {
    await addProduct({ sku: "FIND-ME" });
    await loginAs(page, "staff");
    const request = page.context().request;
    expect((await request.get("/api/products/next-sku")).status()).toBe(403);
    const search = await request.get("/api/products/suggest?q=FIND");
    expect(search.status()).toBe(200);
    expect(await search.text()).toContain("FIND-ME");
    expect((await request.get("/api/customers/suggest?q=a")).status()).toBe(200);
  });
});

test.describe("search endpoints", () => {
  test("never send the cost price, and are not cached", async ({ page }) => {
    await addProduct({ sku: "COST-1", cost: 123456 });
    await loginAs(page, "admin");
    const response = await page.context().request.get("/api/products/suggest?q=COST");
    expect(response.headers()["cache-control"]).toContain("no-store");
    const body = await response.text();
    expect(body).toContain("COST-1");
    expect(body).not.toContain("123456");
  });

  test("odd or huge search text doesn't break them", async ({ page }) => {
    await loginAs(page, "admin");
    const request = page.context().request;
    for (const q of ["%", "'; drop table products;--", "x".repeat(5000), "%00", "\\"]) {
      for (const path of ["/api/products/suggest", "/api/products/suggest-sale", "/api/customers/suggest"]) {
        const response = await request.get(`${path}?q=${encodeURIComponent(q)}`);
        expect(response.status(), `${path} ${q.slice(0, 20)}`).toBe(200);
      }
    }
    const [{ count }] = await (await import("./helpers")).sql<{ count: number }>("select count(*)::int count from products");
    expect(count).toBe(0);
  });
});

test.describe("a deactivated account", () => {
  test("loses access on its next request even with a valid session", async ({ page }) => {
    const user = await loginAs(page, "staff", { email: "soon-gone@x.test" });
    await (await import("./helpers")).sql("update user_profiles set is_active = false, deactivated_at = now() where id = $1", [user.id]);
    // Regression: this used to bounce between /login and /dashboard forever.
    for (const path of ["/products", "/change-password", "/dashboard"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login$/);
    }
    await expect(page.getByText("อีเมลพนักงาน")).toBeVisible();
  });
});

test("the Japanese language setting shows Japanese first and English second", async ({ page }) => {
  const user = await addUser({ email: "ja@x.test", name: "Yuki", role: "admin", lang: "ja" });
  const { login } = await import("./helpers");
  await login(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: /ようこそ.*\(Welcome\), Yuki/ })).toBeVisible();
});
