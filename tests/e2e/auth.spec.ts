import { expect, test } from "@playwright/test";
import { PASSWORD, addUser, button, clearMails, linkIn, login, loginAs, mails, reset, sql } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

test.describe("signing in", () => {
  test("pages are private: visitors are sent to the login page", async ({ page }) => {
    for (const path of ["/dashboard", "/products", "/customers", "/users", "/tax-rates", "/change-password"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });

  test("API endpoints answer 401 without a session", async ({ request }) => {
    for (const path of ["/api/products/suggest?q=a", "/api/products/suggest-sale?q=a", "/api/customers/suggest?q=a", "/api/products/next-sku"]) {
      expect((await request.get(path)).status(), path).toBe(401);
    }
  });

  test("logs in with the right password and lands on the dashboard @mobile", async ({ page }) => {
    const user = await addUser({ email: "owner@x.test", role: "owner", name: "Boss" });
    await login(page, user.email, user.password);
    await expect(page.getByRole("heading", { name: /Welcome.*Boss/ })).toBeVisible();
  });

  test("wrong password, unknown email and a deactivated account all show the same message", async ({ page }) => {
    const user = await addUser({ email: "staff@x.test" });
    await addUser({ email: "gone@x.test", active: false });
    const attempt = async (email: string, password: string) => {
      await page.goto("/login");
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.getByRole("button", { name: /Log in/ }).click();
      await expect(page.getByText(/Incorrect email or password/)).toBeVisible();
      await expect(page).toHaveURL(/\/login/);
      return (await page.getByText(/Incorrect email or password/).innerText()).trim();
    };
    const wrong = await attempt(user.email, "not-the-password");
    expect(await attempt("nobody@x.test", PASSWORD)).toBe(wrong);
    expect(await attempt("gone@x.test", PASSWORD)).toBe(wrong);
  });

  test("a failed login is written to the audit log; a successful one is not", async ({ page }) => {
    const user = await addUser({ email: "staff@x.test" });
    await page.goto("/login");
    await page.locator("#email").fill(user.email);
    await page.locator("#password").fill("wrong-wrong-wrong");
    await page.getByRole("button", { name: /Log in/ }).click();
    await expect(page.getByText(/Incorrect email or password/)).toBeVisible();
    await login(page, user.email, user.password);
    const actions = (await sql<{ action: string }>("select action from audit_logs order by created_at")).map((r) => r.action);
    expect(actions).toEqual(["auth.login_failed"]);
  });

  test("logging out ends the session", async ({ page }) => {
    await loginAs(page, "staff");
    await page.getByRole("button", { name: /Log out/ }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    expect((await sql<{ action: string }>("select action from audit_logs where action in ('auth.login', 'auth.logout')")).length).toBe(0);
  });

  test("the language toggle switches the login page between Thai and Japanese @mobile", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("อีเมลพนักงาน")).toBeVisible();
    await page.getByRole("button", { name: "日本語" }).click();
    await expect(page.getByText("スタッフのメールアドレス")).toBeVisible();
    await expect(page.getByText(/Staff Email/)).toBeVisible(); // English always stays
  });
});

test.describe("forgot password", () => {
  const ask = async (page: import("@playwright/test").Page, email: string) => {
    await page.goto("/forgot-password");
    await page.locator('input[name="email"]').fill(email);
    await button(page, "Send link").click();
    await expect(page.getByText(/If this email has an account/)).toBeVisible();
  };

  test("the answer is the same for unknown and deactivated emails, and no email is sent", async ({ page }) => {
    await addUser({ email: "gone@x.test", active: false });
    await ask(page, "nobody@x.test");
    await ask(page, "gone@x.test");
    expect(await mails()).toHaveLength(0);
  });

  test("the form disappears once the link is sent (it can't be pressed again)", async ({ page }) => {
    await addUser({ email: "staff@x.test" });
    await ask(page, "staff@x.test");
    await expect(page.locator('input[name="email"]')).toHaveCount(0);
    await expect(button(page, "Send link")).toHaveCount(0);
  });

  test("a full reset: email -> Continue -> new password -> login page -> sign in", async ({ page, browser }) => {
    const user = await addUser({ email: "staff@x.test", name: "Somchai" });
    await ask(page, user.email);

    const sent = await mails();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(user.email);
    expect(sent[0].text).toContain("Somchai");
    const link = linkIn(sent[0]);

    // A mail scanner that merely opens the link must not use it up.
    expect((await fetch(link)).status).toBe(200);

    const fresh = await (await browser.newContext()).newPage();
    await fresh.goto(link);
    await button(fresh, "Continue").click();
    await expect(fresh).toHaveURL(/\/reset-password$/);

    const submit = async (password: string, confirm: string) => {
      await fresh.locator("#password").fill(password);
      await fresh.locator("#confirm").fill(confirm);
      await button(fresh, "Save password").click();
    };
    await submit("short", "short");
    await expect(fresh.getByText(/at least 12 characters/)).toBeVisible();
    await submit("a-long-enough-password-1", "a-long-enough-password-2");
    await expect(fresh.getByText(/don't match/)).toBeVisible();
    await submit(PASSWORD, PASSWORD);
    await expect(fresh.getByText(/must be different from the old one/)).toBeVisible();

    await submit("my-brand-new-password-1", "my-brand-new-password-1");
    await expect(fresh).toHaveURL(/\/login\?reset=1/);
    await expect(fresh.getByText(/Your password is set/)).toBeVisible();

    // The old password no longer works, the new one does.
    await fresh.locator("#email:visible").fill(user.email);
    await fresh.locator("#password:visible").fill(PASSWORD);
    await fresh.getByRole("button", { name: /Log in/ }).click();
    await expect(fresh.getByText(/Incorrect email or password/)).toBeVisible();
    await login(fresh, user.email, "my-brand-new-password-1");

    const actions = (await sql<{ action: string }>("select action from audit_logs where action like 'auth.password%' order by created_at")).map((r) => r.action);
    expect(actions).toEqual(["auth.password_reset_requested", "auth.password_reset"]);
  });

  test("a link works only once, and a new request within a minute sends nothing more", async ({ page, browser }) => {
    const user = await addUser({ email: "staff@x.test" });
    await ask(page, user.email);
    await ask(page, user.email); // limited: no second email
    expect(await mails()).toHaveLength(1);
    const link = linkIn((await mails())[0]);

    const first = await (await browser.newContext()).newPage();
    await first.goto(link);
    await button(first, "Continue").click();
    await expect(first).toHaveURL(/\/reset-password$/);

    const second = await (await browser.newContext()).newPage();
    await second.goto(link);
    await button(second, "Continue").click();
    await expect(second.getByText(/invalid or has expired/)).toBeVisible();
    // After a failure the Continue button is replaced by a way to get a new link.
    await expect(button(second, "Continue")).toHaveCount(0);
    await expect(second.getByRole("link", { name: /Request a new link/ })).toBeVisible();
  });

  test("the new-password page can't be opened by a signed-in user who didn't use a link", async ({ page }) => {
    await loginAs(page, "staff");
    await page.goto("/reset-password");
    await expect(page).toHaveURL(/\/forgot-password/);
  });

  test("a deactivated account can't use a link that was sent before it was deactivated", async ({ page, browser }) => {
    const user = await addUser({ email: "staff@x.test" });
    await ask(page, user.email);
    const link = linkIn((await mails())[0]);
    await sql("update user_profiles set is_active = false, deactivated_at = now() where id = $1", [user.id]);
    const fresh = await (await browser.newContext()).newPage();
    await fresh.goto(link);
    await button(fresh, "Continue").click();
    await expect(fresh.getByText(/invalid or has expired/)).toBeVisible();
  });
});

test.describe("changing your own password", () => {
  test("needs the current password, 12+ characters and a different new one", async ({ page }) => {
    await loginAs(page, "staff");
    await page.goto("/change-password");
    const submit = async (current: string, password: string, confirm: string) => {
      await page.locator("#current").fill(current);
      await page.locator("#password").fill(password);
      await page.locator("#confirm").fill(confirm);
      await button(page, "Save password").click();
    };
    await submit("wrong-current-password", "a-long-enough-password-1", "a-long-enough-password-1");
    await expect(page.getByText(/current password is incorrect/)).toBeVisible();
    await submit(PASSWORD, "short", "short");
    await expect(page.getByText(/at least 12 characters/)).toBeVisible();
    await submit(PASSWORD, PASSWORD, PASSWORD);
    await expect(page.getByText(/must be different from the old one/)).toBeVisible();
  });

  test("works, keeps this device signed in and signs the other devices out", async ({ page, browser }) => {
    const user = await addUser({ email: "staff@x.test" });
    await login(page, user.email, user.password);
    const other = await (await browser.newContext()).newPage();
    await login(other, user.email, user.password);

    await page.goto("/change-password");
    await page.locator("#current").fill(PASSWORD);
    await page.locator("#password").fill("my-own-new-password-1");
    await page.locator("#confirm").fill("my-own-new-password-1");
    await button(page, "Save password").click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/products");
    await expect(page).toHaveURL(/\/products/); // still signed in here
    await other.goto("/products");
    await expect(other).toHaveURL(/\/login/); // the other device was signed out

    const fresh = await (await browser.newContext()).newPage();
    await login(fresh, user.email, "my-own-new-password-1");
    expect((await sql("select 1 from audit_logs where action = 'auth.password_change'")).length).toBe(1);
  });
});

test("the sidebar has a Change password link", async ({ page }) => {
  await loginAs(page, "staff");
  await page.getByRole("link", { name: /Change password/ }).first().click();
  await expect(page).toHaveURL(/\/change-password/);
  await clearMails();
});
