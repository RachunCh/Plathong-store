import { expect, test, type Page } from "@playwright/test";
import {
  PASSWORD, addUser, adminCalls, button, clearMails, expectMessage, linkIn, login, loginAs, mails, reset, sql,
} from "./helpers";

test.beforeEach(async () => {
  await reset();
  await clearMails();
});

const toggle = (page: Page) => page.getByRole("switch");
const profile = (email: string) =>
  sql<{ display_name: string; role: string; is_active: boolean; preferred_language: string }>(
    `select p.display_name, r.code role, p.is_active, p.preferred_language from user_profiles p
     join roles r on r.id = p.role_id join auth.users u on u.id = p.id where u.email = $1`,
    [email],
  );

async function createUser(page: Page, values: { email: string; name: string}) {
  await page.goto("/users/new");
  await page.locator('input[name="email"]').fill(values.email);
  await page.locator('input[name="displayName"]').fill(values.name);
  await button(page, "Add user").click();
}

const roleOptions = (page: Page) => page.locator('select[name="roleId"] option').allInnerTexts();

test.describe("adding a user", () => {
  test("creates the account, with no password, and emails a link the person uses to set their own", async ({ page, browser }) => {
    await loginAs(page, "owner");
    await page.goto("/users/new");
    await page.locator('input[name="email"]').fill("new.staff@x.test");
    await page.locator('input[name="displayName"]').fill("Somying");
    await page.locator('select[name="preferredLanguage"]').selectOption("ja");
    await button(page, "Add user").click();
    await expect(page).toHaveURL(/\/users\?saved=created/);

    expect(await profile("new.staff@x.test")).toEqual([
      { display_name: "Somying", role: "staff", is_active: true, preferred_language: "ja" },
    ]);
    expect((await adminCalls()).find((call) => call.op === "create_user")?.hasPassword).toBeFalsy();

    const sent = await mails();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("new.staff@x.test");
    expect(sent[0].text).not.toContain(PASSWORD);

    const fresh = await (await browser.newContext()).newPage();
    await fresh.goto(linkIn(sent[0]));
    await button(fresh, "Continue").click();
    await fresh.locator("#password").fill("somying-own-password-1");
    await fresh.locator("#confirm").fill("somying-own-password-1");
    await button(fresh, "Save password").click();
    await expect(fresh).toHaveURL(/\/login\?reset=1/);
    await login(fresh, "new.staff@x.test", "somying-own-password-1");
  });

  test("new users start as Staff, and an Owner may also pick Admin or Owner", async ({ page }) => {
    await loginAs(page, "owner");
    await page.goto("/users/new");
    expect(await roleOptions(page)).toHaveLength(3);
    const [staff] = await sql<{ id: string }>("select id from roles where code = 'staff'");
    await expect(page.locator('select[name="roleId"]')).toHaveValue(staff.id);
  });

  test("an Admin can only add Staff", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/users/new");
    expect(await roleOptions(page)).toHaveLength(1);
    const [staff] = await sql<{ id: string }>("select id from roles where code = 'staff'");
    await expect(page.locator('select[name="roleId"]')).toHaveValue(staff.id);
  });

  test("a forged Owner role from an Admin is refused", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/users/new");
    const [owner] = await sql<{ id: string }>("select id from roles where code = 'owner'");
    // Only the Staff option exists for an Admin; point it at the Owner role.
    await page.locator('select[name="roleId"] option').evaluate((option, id) => {
      (option as HTMLOptionElement).value = id;
    }, owner.id);
    await page.locator('input[name="email"]').fill("sneaky@x.test");
    await page.locator('input[name="displayName"]').fill("Sneaky");
    await button(page, "Add user").click();
    await expectMessage(page, "You can't manage this user or assign this role");
    expect(await profile("sneaky@x.test")).toEqual([]);
    expect(await mails()).toHaveLength(0);
  });

  test("refuses an invalid or already used email", async ({ page }) => {
    await addUser({ email: "taken@x.test", role: "staff" });
    await loginAs(page, "admin");

    await createUser(page, { email: "a@b", name: "A" });
    await expectMessage(page, "Invalid email address");

    await page.locator('input[name="email"]').fill("TAKEN@x.test");
    await button(page, "Add user").click();
    await expectMessage(page, "An account with this email already exists");
  });

  test("if the email can't be delivered, no account is left behind", async ({ page }) => {
    await loginAs(page, "admin");
    await createUser(page, { email: "fail@x.test", name: "Unlucky" });
    await expectMessage(
      page,
      "The set-password email couldn't be sent, so the account was not created. Check the email address and mail settings, then try again.",
    );
    expect(await profile("fail@x.test")).toEqual([]);
    expect(await sql("select 1 from auth.users where email = 'fail@x.test'")).toEqual([]);
  });

  test("if the one-time link can't be made, no account is left behind", async ({ page }) => {
    await loginAs(page, "admin");
    await createUser(page, { email: "nolink@x.test", name: "Unlucky" });
    await expect(page).not.toHaveURL(/saved=created/);
    expect(await profile("nolink@x.test")).toEqual([]);
    expect(await mails()).toHaveLength(0);
  });
});

test.describe("editing and deactivating", () => {
  test("an Admin edits a Staff member; the email is read-only", async ({ page }) => {
    const staff = await addUser({ email: "staff1@x.test", name: "Old name", role: "staff" });
    await loginAs(page, "admin");
    await page.goto(`/users/${staff.id}`);
    await expect(page.locator('input[name="emailShown"]')).toHaveAttribute("readonly", "");
    await page.locator('input[name="displayName"]').fill("New name");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await profile("staff1@x.test"))[0].display_name).toBe("New name");
  });

  test("a deactivated person can't sign in; reactivating lets them in again", async ({ page, browser }) => {
    const staff = await addUser({ email: "staff2@x.test", role: "staff" });
    await loginAs(page, "admin");
    await page.goto(`/users/${staff.id}`);
    await toggle(page).click();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await profile("staff2@x.test"))[0].is_active).toBe(false);

    const other = await (await browser.newContext()).newPage();
    await other.goto("/login");
    await other.locator("#email:visible").fill(staff.email);
    await other.locator("#password:visible").fill(PASSWORD);
    await other.getByRole("button", { name: /Log in/ }).click();
    await expect(other.getByText(/Incorrect email or password/)).toBeVisible();

    await page.goto(`/users/${staff.id}`);
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
    await toggle(page).click();
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    await login(other, staff.email);
  });

  test("you can rename yourself but not change your own role or deactivate yourself", async ({ page }) => {
    const me = await loginAs(page, "admin");
    await page.goto(`/users/${me.id}`);
    await expect(page.locator('input[name="roleShown"]')).toHaveAttribute("readonly", "");
    await expect(toggle(page)).toHaveCount(0);
    await page.locator('input[name="displayName"]').fill("Renamed Admin");
    await button(page, "Save").click();
    await expect(page).toHaveURL(/saved=updated/);
    expect((await profile(me.email))[0]).toMatchObject({ display_name: "Renamed Admin", role: "admin", is_active: true });
  });

  test("an Admin can't open another Admin or an Owner", async ({ page }) => {
    const owner = await addUser({ email: "boss@x.test", role: "owner" });
    const admin = await addUser({ email: "admin2@x.test", role: "admin" });
    await loginAs(page, "admin");
    for (const target of [owner, admin]) {
      await page.goto(`/users/${target.id}`);
      await expect(page.locator('input[name="displayName"]')).toHaveCount(0);
    }
  });

  test("the switch keeps its position after a failed save", async ({ page }) => {
    const staff = await addUser({ email: "staff3@x.test", role: "staff" });
    await loginAs(page, "owner");
    await page.goto(`/users/${staff.id}`);
    await toggle(page).click();
    await page.locator('input[name="displayName"]').fill("");
    await button(page, "Save").click();
    await expect(page.locator("p.text-red-600:visible").first()).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
  });
});

test.describe("who can manage users", () => {
  test("Staff don't get the users pages", async ({ page }) => {
    await loginAs(page, "staff");
    for (const path of ["/users", "/users/new"]) {
      await page.goto(path);
      await expect(page.getByText(/don't have permission|ไม่มีสิทธิ์/i).first()).toBeVisible();
    }
  });

  test("an Admin never sees an Owner: not in the list (name, email or count), and the Owner's page is simply not found", async ({ page }) => {
    const owner = await addUser({ email: "boss@x.test", name: "Big Boss", role: "owner" });
    await addUser({ email: "other-admin@x.test", name: "Other Admin", role: "admin" });
    await addUser({ email: "cashier@x.test", name: "Cashier", role: "staff" });
    await loginAs(page, "admin", { name: "Me Admin" });

    await page.goto("/users");
    await expect(page.getByRole("row", { name: /Me Admin/ })).toContainText("(You)");
    await expect(page.getByRole("row", { name: /Other Admin/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Cashier/ })).toBeVisible();
    await expect(page.getByText("3 users")).toBeVisible();
    await expect(page.getByText("Big Boss")).toHaveCount(0);
    await expect(page.getByText("boss@x.test")).toHaveCount(0);
    await expect(page.getByText("(Owner)", { exact: false }).filter({ hasText: "เจ้าของ" })).toHaveCount(0);
    expect(await page.content()).not.toContain("boss@x.test");

    await page.goto(`/users/${owner.id}`);
    await expect(page.locator("body")).toContainText(/could not be found/i);
    await expect(page.locator('input[name="displayName"]')).toHaveCount(0);
  });

  test("an Owner sees everyone, including other Owners", async ({ page }) => {
    await addUser({ email: "boss2@x.test", name: "Second Boss", role: "owner" });
    await addUser({ email: "admin3@x.test", name: "An Admin", role: "admin" });
    await loginAs(page, "owner", { name: "The Boss" });
    await page.goto("/users");
    await expect(page.getByRole("row", { name: /Second Boss/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /An Admin/ })).toBeVisible();
    await expect(page.getByText("3 users")).toBeVisible();
  });

  test("the list shows the signed-in person as You, with role and status", async ({ page }) => {
    await addUser({ email: "someone@x.test", name: "Someone", role: "staff", active: false });
    await loginAs(page, "owner", { name: "The Boss" });
    await page.goto("/users");
    await expect(page.getByRole("row", { name: /The Boss/ })).toContainText("(You)");
    await expect(page.getByRole("row", { name: /Someone/ })).toContainText("(Inactive)");
  });
});
