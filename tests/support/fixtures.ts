import { randomUUID } from "node:crypto";
import { rows, run } from "./db-helpers";

// Small helpers that insert test data straight into the database.

export async function roleId(code: "owner" | "admin" | "staff"): Promise<string> {
  const [row] = await rows<{ id: string }>("select id from roles where code = $1", [code]);
  return row.id;
}

export async function taxRateId(percentage = 8): Promise<string> {
  const [row] = await rows<{ id: string }>(
    "select id from tax_rates where rate_percentage = $1",
    [percentage],
  );
  return row.id;
}

export async function addUser(
  options: {
    email?: string;
    name?: string;
    role?: "owner" | "admin" | "staff";
    lang?: "th" | "ja";
    active?: boolean;
  } = {},
): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = options.email ?? `user-${id.slice(0, 8)}@test.local`;
  const active = options.active ?? true;
  await run("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  await run(
    `insert into user_profiles (id, display_name, preferred_language, role_id, is_active, deactivated_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      id,
      options.name ?? "Test User",
      options.lang ?? "th",
      await roleId(options.role ?? "staff"),
      active,
      active ? null : new Date().toISOString(),
    ],
  );
  return { id, email };
}

let skuCounter = 0;

export async function addProduct(
  options: {
    sku?: string;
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
  } = {},
): Promise<string> {
  skuCounter += 1;
  const [row] = await rows<{ id: string }>(
    `insert into products (sku, barcode, name_th, name_ja, tax_rate_id, category_id, standard_price, cost_price, stock_quantity, low_stock_threshold, is_active, sold_by_weight)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
    [
      options.sku ?? `T-${String(skuCounter).padStart(4, "0")}`,
      options.barcode ?? null,
      options.nameTh ?? `สินค้า ${skuCounter}`,
      options.nameJa ?? `商品${skuCounter}`,
      await taxRateId(options.taxPercentage ?? 8),
      options.categoryId ?? null,
      options.price ?? 100,
      options.cost ?? null,
      options.stock ?? 0,
      options.threshold ?? 0,
      options.active ?? true,
      options.soldByWeight ?? false,
    ],
  );
  return row.id;
}

export async function addCategory(nameTh: string, nameJa = nameTh, sortOrder = 0): Promise<string> {
  const [row] = await rows<{ id: string }>(
    "insert into categories (name_th, name_ja, sort_order) values ($1,$2,$3) returning id",
    [nameTh, nameJa, sortOrder],
  );
  return row.id;
}

export async function addGroup(name: string): Promise<string> {
  const [row] = await rows<{ id: string }>(
    "insert into customer_groups (name) values ($1) returning id",
    [name],
  );
  return row.id;
}

export async function addCustomer(
  options: { name?: string; phone?: string | null; groupId: string; active?: boolean },
): Promise<string> {
  const [row] = await rows<{ id: string }>(
    "insert into customers (name, phone, customer_group_id, is_active) values ($1,$2,$3,$4) returning id",
    [options.name ?? "Customer", options.phone ?? null, options.groupId, options.active ?? true],
  );
  return row.id;
}

// A pack name from the managed list (the base data already has Pack, Box, Bag, Dozen, Case, Set).
export async function packNameId(nameTh = "กล่อง"): Promise<string> {
  const [row] = await rows<{ id: string }>("select id from pack_names where name_th = $1", [nameTh]);
  return row.id;
}

// A pack (second price) for a product: contents are in the product's own unit (pieces, or kg).
export async function addPack(options: {
  productId: string;
  contents: number;
  price: number;
  nameTh?: string;
  barcode?: string | null;
}): Promise<string> {
  const [row] = await rows<{ id: string }>(
    "insert into product_packs (product_id, pack_name_id, contents, price, barcode) values ($1,$2,$3,$4,$5) returning id",
    [options.productId, await packNameId(options.nameTh), options.contents, options.price, options.barcode ?? null],
  );
  return row.id;
}

// A set of products sold together at prices of their own: each item is a product, how many one set
// holds, and its price inside the set.
export async function addSet(options: {
  nameTh: string;
  nameJa?: string;
  active?: boolean;
  items: { productId: string; quantity?: number; price: number }[];
}): Promise<string> {
  const [set] = await rows<{ id: string }>(
    "insert into product_sets (name_th, name_ja, is_active) values ($1,$2,$3) returning id",
    [options.nameTh, options.nameJa ?? options.nameTh, options.active ?? true],
  );
  for (const [index, item] of options.items.entries()) {
    await run("insert into product_set_items (set_id, product_id, quantity, price, position) values ($1,$2,$3,$4,$5)", [
      set.id, item.productId, item.quantity ?? 1, item.price, index + 1,
    ]);
  }
  return set.id;
}
