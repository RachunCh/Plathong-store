import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { customerGroups, customers, packNames, productGroupPrices, productPackGroupPrices, productPacks, products, taxRates } from "@/db/schema";
import { FEE_TAX_RATE } from "./delivery";

// What the checkout and the register's price quote both read, so they can never disagree
// about a product or a price.

export type Executor = Pick<typeof db, "select">;

export type SaleProduct = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  standardPrice: number;
  stock: number;
  soldByWeight: boolean;
  // Server-side only: copied onto the sale line for the Owner's profit report.
  costPrice: number | null;
  isActive: boolean;
  taxRateId: string;
  ratePercentage: string;
  imagePath: string | null;
};

// `lock` keeps the rows locked until the transaction ends (used when paying).
export async function loadProducts(executor: Executor, ids: string[], lock: boolean): Promise<Map<string, SaleProduct>> {
  if (ids.length === 0) return new Map();
  const query = executor
    .select({
      id: products.id,
      sku: products.sku,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      standardPrice: products.standardPrice,
      stock: products.stockQuantity,
      soldByWeight: products.soldByWeight,
      costPrice: products.costPrice,
      isActive: products.isActive,
      taxRateId: products.taxRateId,
      ratePercentage: taxRates.ratePercentage,
      imagePath: products.imagePath,
    })
    .from(products)
    .innerJoin(taxRates, eq(taxRates.id, products.taxRateId))
    .where(inArray(products.id, ids))
    // A fixed order, so two cashiers selling the same things can't lock crosswise.
    .orderBy(asc(products.id));
  const found = lock ? await query.for("update", { of: products }) : await query;
  return new Map(found.map((product) => [product.id, product]));
}

// A product's pack (Box of 10): sold at its own price; one pack takes `contents` out of the stock.
export type SalePack = {
  id: string;
  productId: string;
  nameTh: string;
  nameJa: string;
  contents: number;
  price: number;
};

export async function loadPacks(executor: Executor, ids: string[]): Promise<Map<string, SalePack>> {
  if (ids.length === 0) return new Map();
  const found = await executor
    .select({
      id: productPacks.id,
      productId: productPacks.productId,
      nameTh: packNames.nameTh,
      nameJa: packNames.nameJa,
      contents: productPacks.contents,
      price: productPacks.price,
    })
    .from(productPacks)
    .innerJoin(packNames, eq(packNames.id, productPacks.packNameId))
    .where(inArray(productPacks.id, ids));
  return new Map(found.map((pack) => [pack.id, pack]));
}

// The pack of each of these products (product id -> pack), for the automatic pack pricing of loose pieces.
export async function loadPacksByProduct(executor: Executor, productIds: string[]): Promise<Map<string, SalePack>> {
  if (productIds.length === 0) return new Map();
  const found = await executor
    .select({
      id: productPacks.id,
      productId: productPacks.productId,
      nameTh: packNames.nameTh,
      nameJa: packNames.nameJa,
      contents: productPacks.contents,
      price: productPacks.price,
    })
    .from(productPacks)
    .innerJoin(packNames, eq(packNames.id, productPacks.packNameId))
    .where(inArray(productPacks.productId, productIds));
  return new Map(found.map((pack) => [pack.productId, pack]));
}

// A customer's group's special pack prices (pack id -> price).
export async function loadPackGroupPrices(executor: Executor, groupId: string, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const specials = await executor
    .select({ packId: productPackGroupPrices.packId, price: productPackGroupPrices.price })
    .from(productPackGroupPrices)
    .where(and(eq(productPackGroupPrices.customerGroupId, groupId), inArray(productPackGroupPrices.packId, ids)));
  return new Map(specials.map((special) => [special.packId, special.price]));
}

export type SaleCustomer = {
  id: string;
  name: string;
  isActive: boolean;
  groupId: string;
  groupName: string;
};

export async function loadCustomer(executor: Executor, customerId: string): Promise<SaleCustomer | null> {
  const [row] = await executor
    .select({
      id: customers.id,
      name: customers.name,
      isActive: customers.isActive,
      groupId: customers.customerGroupId,
      groupName: customerGroups.name,
    })
    .from(customers)
    .innerJoin(customerGroups, eq(customerGroups.id, customers.customerGroupId))
    .where(eq(customers.id, customerId));
  return row ?? null;
}

// A customer's group's special prices for these products (product id -> price).
export async function loadGroupPrices(executor: Executor, groupId: string, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const specials = await executor
    .select({ productId: productGroupPrices.productId, price: productGroupPrices.price })
    .from(productGroupPrices)
    .where(and(eq(productGroupPrices.customerGroupId, groupId), inArray(productGroupPrices.productId, ids)));
  return new Map(specials.map((special) => [special.productId, special.price]));
}

// The tax rate delivery charges are taxed at (the standard 10%), when it exists and is on.
export async function loadFeeRate(executor: Executor): Promise<{ id: string; ratePercentage: string } | null> {
  const [rate] = await executor
    .select({ id: taxRates.id, ratePercentage: taxRates.ratePercentage })
    .from(taxRates)
    .where(and(eq(taxRates.ratePercentage, FEE_TAX_RATE.toFixed(2)), eq(taxRates.isActive, true)));
  return rate ?? null;
}
