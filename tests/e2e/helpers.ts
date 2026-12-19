import { expect, type Page } from "@playwright/test";

export const SERVICES = "http://127.0.0.1:54400";
export const PASSWORD = "test-password-1234";

async function call<T = unknown>(path: string, body?: unknown, method = "POST"): Promise<T> {
  const response = await fetch(`${SERVICES}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify(body ?? {}),
  });
  if (!response.ok) throw new Error(`${path} failed: ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

// Empties the database and puts the base data back (roles, permissions, tax rates).
export const reset = () => call("/_reset");

// Runs SQL against the test database, for arranging data and checking results.
export async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  return call<T[]>("/_sql", { q: query, params });
}

export type Role = "owner" | "admin" | "staff";

export async function addUser(options: {
  email: string;
  name?: string;
  role?: Role;
  lang?: "th" | "ja";
  password?: string;
  active?: boolean;
}): Promise<{ id: string; email: string; password: string }> {
  const password = options.password ?? PASSWORD;
  const user = await call<{ id: string; email: string }>("/_user", { ...options, password });
  return { ...user, password };
}

export const mails = () => call<{ to: string; subject: string; text: string }[]>("/_mails", undefined, "GET");
export const clearMails = () => call("/_mails", undefined, "DELETE");
export const adminCalls = () => call<{ op: string; email?: string; hasPassword?: boolean }[]>("/_admin_calls", undefined, "GET");

// The one-time link inside a reset / welcome email.
export function linkIn(mail: { text: string }): string {
  const match = mail.text.match(/https?:\/\/\S+\/reset-password\/confirm\?\S+/);
  if (!match) throw new Error("no reset link in the email");
  return match[0];
}

export async function addProduct(options: {
  sku: string;
  nameTh?: string;
  nameJa?: string;
  price?: number;
  cost?: number | null;
  stock?: number;
  threshold?: number;
  active?: boolean;
  taxPercentage?: number;
  categoryId?: string | null;
  barcode?: string | null;
  soldByWeight?: boolean;
}): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `insert into products (sku, barcode, name_th, name_ja, tax_rate_id, category_id, standard_price, cost_price, stock_quantity, low_stock_threshold, is_active, sold_by_weight)
     values ($1,$2,$3,$4,(select id from tax_rates where rate_percentage = $5),$6,$7,$8,$9,$10,$11,$12) returning id`,
    [
      options.sku, options.barcode ?? null, options.nameTh ?? `สินค้า ${options.sku}`, options.nameJa ?? `商品 ${options.sku}`,
      options.taxPercentage ?? 8, options.categoryId ?? null, options.price ?? 100, options.cost === undefined ? 50 : options.cost, // a product made by hand has a cost, as the form requires; pass null for an old one without
      options.stock ?? 0, options.threshold ?? 0, options.active ?? true, options.soldByWeight ?? false,
    ],
  );
  return row.id;
}

// A pack (second price) for a product, named from the managed list (Pack, Box, Bag, Dozen, Case, Set).
export async function addPack(options: { productId: string; contents: number; price: number; nameTh?: string; barcode?: string | null }): Promise<string> {
  const [row] = await sql<{ id: string }>(
    "insert into product_packs (product_id, pack_name_id, contents, price, barcode) values ($1,(select id from pack_names where name_th = $2),$3,$4,$5) returning id",
    [options.productId, options.nameTh ?? "กล่อง", options.contents, options.price, options.barcode ?? null],
  );
  return row.id;
}

// A set of products sold together: each item is a product, how many one set holds, and its price in the set.
export async function addSet(options: { nameTh: string; nameJa?: string; active?: boolean; items: { productId: string; quantity?: number; price: number }[] }): Promise<string> {
  const [set] = await sql<{ id: string }>("insert into product_sets (name_th, name_ja, is_active) values ($1,$2,$3) returning id", [options.nameTh, options.nameJa ?? options.nameTh, options.active ?? true]);
  for (const [index, item] of options.items.entries()) {
    await sql("insert into product_set_items (set_id, product_id, quantity, price, position) values ($1,$2,$3,$4,$5)", [set.id, item.productId, item.quantity ?? 1, item.price, index + 1]);
  }
  return set.id;
}

export async function addGroup(name: string): Promise<string> {
  const [row] = await sql<{ id: string }>("insert into customer_groups (name) values ($1) returning id", [name]);
  return row.id;
}

export async function addCustomer(options: { name: string; groupId: string; phone?: string | null; active?: boolean }): Promise<string> {
  const [row] = await sql<{ id: string }>(
    "insert into customers (name, phone, customer_group_id, is_active) values ($1,$2,$3,$4) returning id",
    [options.name, options.phone ?? null, options.groupId, options.active ?? true],
  );
  return row.id;
}

export async function addCategory(nameTh: string, nameJa = nameTh, sortOrder = 0): Promise<string> {
  const [row] = await sql<{ id: string }>(
    "insert into categories (name_th, name_ja, sort_order) values ($1,$2,$3) returning id",
    [nameTh, nameJa, sortOrder],
  );
  return row.id;
}

// ---- driving the browser ----------------------------------------------------

// Logs in through the real login form and waits for the dashboard.
export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  // ":visible": Next.js keeps the page you came from hidden in the DOM.
  await page.locator("#email:visible").fill(email);
  await page.locator("#password:visible").fill(password);
  await page.getByRole("button", { name: /Log in/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

// Makes a user with the role and logs them in.
export async function loginAs(page: Page, role: Role, extra: { email?: string; name?: string } = {}) {
  const user = await addUser({ email: extra.email ?? `${role}@x.test`, name: extra.name ?? `${role} user`, role });
  await login(page, user.email, user.password);
  return user;
}

// The buttons carry Thai text first and English second, e.g. "บันทึก (Save)".
export const button = (page: Page, english: string) =>
  page.getByRole("button", { name: new RegExp(`\\(${english}\\)`) });
export const link = (page: Page, english: string) =>
  page.getByRole("link", { name: new RegExp(`\\(${english}\\)`) });

// Red validation messages and the green/red status line currently visible.
export async function messages(page: Page): Promise<string[]> {
  return (await page.locator("p.text-red-600:visible, [role=status]:visible").allInnerTexts()).map((text) => text.trim()).filter(Boolean);
}

// The English half of a bilingual message: "ข้อความ (English text)" -> "English text".
export function english(message: string): string {
  const match = message.match(/\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/);
  return match ? match[1] : message;
}

// Waits for the form submission to finish (the button text returns from "Saving…").
export async function settle(page: Page, ms = 800) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(ms);
}

// Waits until a message with this English text is on screen (no fixed sleeping).
export async function expectMessage(page: Page, englishText: string) {
  await expect.poll(async () => (await messages(page)).map(english), { timeout: 10_000 }).toContain(englishText);
}

// A home delivery needs its parcels: the number of them, then each parcel's delivery fee (and, for a cool or freeze
// parcel, its type and additional fee). Call it after the delivery radio was chosen.
export async function fillParcels(page: Page, parcels: { fee: number; kind?: "cool" | "freeze" | "normal"; extra?: number }[] = [{ fee: 500 }]) {
  const form = page.getByTestId("delivery-form").filter({ visible: true });
  await form.getByTestId("parcel-count").fill(String(parcels.length));
  for (const [index, parcel] of parcels.entries()) {
    const n = index + 1;
    await form.getByLabel(new RegExp(`Delivery fee\\) ${n}$`)).fill(String(parcel.fee));
    if (parcel.kind && parcel.kind !== "normal") {
      await form.getByLabel(new RegExp(`Type\\) ${n}$`)).selectOption({ label: parcel.kind === "cool" ? "แช่เย็น (Cool)" : "แช่แข็ง (Freeze)" });
      await form.getByLabel(new RegExp(`Additional fee\\) ${n}$`)).fill(String(parcel.extra ?? 100));
    }
  }
}
