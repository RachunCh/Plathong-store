import "server-only";

import { and, asc, count, desc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  categories,
  customerGroups,
  productGroupPrices,
  products,
  stockMovements,
  taxRates,
} from "@/db/schema";
import {
  isForeignKeyViolation,
  uniqueViolationName,
} from "@/server/db-errors";
import { productImageUrl } from "@/server/storage";
import type { GroupPriceInput, ProductInput } from "./schema";
import { productSearchCondition } from "./search";

export const PAGE_SIZE = 25;

// Only the fields the list shows.
export type ProductRow = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  categoryNameTh: string | null;
  categoryNameJa: string | null;
  ratePercentage: string;
  standardPrice: number;
  stockQuantity: number;
  lowStockThreshold: number;
  soldByWeight: boolean;
  isActive: boolean;
  imageUrl: string | null;
};

export type ProductSuggestion = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  barcode: string | null;
  standardPrice: number;
  stockQuantity: number;
  soldByWeight: boolean;
  imageUrl: string | null;
};

export type ProductFilter = {
  q: string;
  categoryId: string | null;
  status: "all" | "active" | "inactive";
  stock: "all" | "low" | "out" | "refill";
  page: number;
};

export type ProductDetail = {
  id: string;
  sku: string;
  barcode: string | null;
  nameTh: string;
  nameJa: string;
  categoryId: string | null;
  taxRateId: string;
  standardPrice: number;
  costPrice: number | null;
  stockQuantity: number;
  lowStockThreshold: number;
  soldByWeight: boolean;
  isActive: boolean;
  imageUrl: string | null;
  imagePath: string | null;
  groupPrices: Record<string, number>;
  updatedAt: string;
};

// What goes into the audit log (no photo URL, only the stored path).
export type ProductSnapshot = {
  id: string;
  sku: string;
  barcode: string | null;
  nameTh: string;
  nameJa: string;
  categoryId: string | null;
  taxRateId: string;
  standardPrice: number;
  costPrice: number | null;
  lowStockThreshold: number;
  soldByWeight: boolean;
  isActive: boolean;
  imagePath: string | null;
  groupPrices: GroupPriceInput[];
};

export type SaveProductError =
  | "duplicate_sku"
  | "duplicate_barcode"
  | "invalid_reference"
  | "weight_has_decimal_stock"
  | "not_found";

export type SaveProductResult =
  | {
      ok: true;
      before: ProductSnapshot | null;
      after: ProductSnapshot;
      openingStock: number;
      replacedImagePath: string | null;
    }
  | { ok: false; error: SaveProductError };

function toSaveError(error: unknown): SaveProductError | null {
  const unique = uniqueViolationName(error);
  if (unique !== null) {
    if (unique.includes("barcode")) return "duplicate_barcode";
    if (unique.includes("sku")) return "duplicate_sku";
  }
  if (isForeignKeyViolation(error)) return "invalid_reference";
  return null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A tax rate switched off in the Tax Rates screen can't be given to a product.
async function isTaxRateActive(tx: Tx, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ isActive: taxRates.isActive })
    .from(taxRates)
    .where(eq(taxRates.id, id));
  return Boolean(row?.isActive);
}

async function readSnapshot(
  tx: Tx,
  id: string,
): Promise<ProductSnapshot | null> {
  const [row] = await tx
    .select({
      id: products.id,
      sku: products.sku,
      barcode: products.barcode,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      categoryId: products.categoryId,
      taxRateId: products.taxRateId,
      standardPrice: products.standardPrice,
      costPrice: products.costPrice,
      lowStockThreshold: products.lowStockThreshold,
      soldByWeight: products.soldByWeight,
      isActive: products.isActive,
      imagePath: products.imagePath,
    })
    .from(products)
    .where(eq(products.id, id));
  if (!row) return null;

  const groupPrices = await tx
    .select({
      customerGroupId: productGroupPrices.customerGroupId,
      price: productGroupPrices.price,
    })
    .from(productGroupPrices)
    .where(eq(productGroupPrices.productId, id))
    .orderBy(asc(productGroupPrices.customerGroupId));

  return { ...row, groupPrices };
}

export const SKU_PREFIX = "PT-";

// Next automatic product code: PT-000001, PT-000002, ... It continues after the
// highest existing PT- number, and custom codes don't affect it. It is only a
// suggestion; the unique rule on SKU still decides at save time.
export async function suggestNextSku(): Promise<string> {
  const [row] = await db
    .select({
      highest: sql<string | null>`max(substring(${products.sku} from 4)::bigint)`,
    })
    .from(products)
    .where(sql`${products.sku} ~ '^PT-[0-9]{1,15}$'`);
  const next = Number(row?.highest ?? 0) + 1;
  return `${SKU_PREFIX}${String(next).padStart(6, "0")}`;
}

export async function listProducts(filter: ProductFilter) {
  const conditions: SQL[] = [];
  const search = productSearchCondition(filter.q);
  if (search) conditions.push(search);
  if (filter.categoryId) {
    conditions.push(eq(products.categoryId, filter.categoryId));
  }
  if (filter.status === "active") conditions.push(eq(products.isActive, true));
  if (filter.status === "inactive") conditions.push(eq(products.isActive, false));
  if (filter.stock === "out") conditions.push(eq(products.stockQuantity, 0));
  if (filter.stock === "refill") {
    conditions.push(
      eq(products.isActive, true),
      sql`(${products.stockQuantity} = 0 or ${products.stockQuantity} <= ${products.lowStockThreshold})`,
    );
  }
  if (filter.stock === "low") {
    conditions.push(
      sql`${products.stockQuantity} > 0 and ${products.stockQuantity} <= ${products.lowStockThreshold}`,
    );
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [{ total }] = await db
    .select({ total: count() })
    .from(products)
    .where(where);

  const rows = await db
    .select({
      id: products.id,
      sku: products.sku,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      categoryNameTh: categories.nameTh,
      categoryNameJa: categories.nameJa,
      ratePercentage: taxRates.ratePercentage,
      standardPrice: products.standardPrice,
      stockQuantity: products.stockQuantity,
      lowStockThreshold: products.lowStockThreshold,
      soldByWeight: products.soldByWeight,
      isActive: products.isActive,
      imagePath: products.imagePath,
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(taxRates, eq(taxRates.id, products.taxRateId))
    .where(where)
    .orderBy(asc(sql`lower(${products.sku})`))
    .limit(PAGE_SIZE)
    .offset((filter.page - 1) * PAGE_SIZE);

  return {
    total,
    rows: rows.map(({ imagePath, ...row }): ProductRow => ({
      ...row,
      imageUrl: productImageUrl(imagePath),
    })),
  };
}

// Live suggestions while typing: active products only, best matches first.
export async function suggestProducts(
  query: string,
): Promise<ProductSuggestion[]> {
  const search = productSearchCondition(query);
  if (!search) return [];
  const exact = query.trim().toUpperCase();

  const rows = await db
    .select({
      id: products.id,
      sku: products.sku,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      barcode: products.barcode,
      standardPrice: products.standardPrice,
      stockQuantity: products.stockQuantity,
      soldByWeight: products.soldByWeight,
      imagePath: products.imagePath,
    })
    .from(products)
    .where(and(eq(products.isActive, true), search))
    .orderBy(
      sql`case when upper(${products.sku}) = ${exact} or ${products.barcode} = ${query.trim()} then 0 else 1 end`,
      asc(sql`lower(${products.sku})`),
    )
    .limit(8);

  return rows.map(({ imagePath, ...row }) => ({
    ...row,
    imageUrl: productImageUrl(imagePath),
  }));
}

export async function getProduct(id: string): Promise<ProductDetail | null> {
  const [row] = await db
    .select({
      id: products.id,
      sku: products.sku,
      barcode: products.barcode,
      nameTh: products.nameTh,
      nameJa: products.nameJa,
      categoryId: products.categoryId,
      taxRateId: products.taxRateId,
      standardPrice: products.standardPrice,
      costPrice: products.costPrice,
      stockQuantity: products.stockQuantity,
      lowStockThreshold: products.lowStockThreshold,
      soldByWeight: products.soldByWeight,
      isActive: products.isActive,
      imagePath: products.imagePath,
      updatedAt: products.updatedAt,
    })
    .from(products)
    .where(eq(products.id, id));
  if (!row) return null;

  const prices = await db
    .select({
      customerGroupId: productGroupPrices.customerGroupId,
      price: productGroupPrices.price,
    })
    .from(productGroupPrices)
    .where(eq(productGroupPrices.productId, id));

  const { updatedAt, ...rest } = row;
  return {
    ...rest,
    imageUrl: productImageUrl(row.imagePath),
    groupPrices: Object.fromEntries(
      prices.map((entry) => [entry.customerGroupId, entry.price]),
    ),
    updatedAt: updatedAt.toISOString(),
  };
}

// Choices for the product form.
export async function getFormOptions() {
  const [categoryRows, taxRateRows, groupRows] = await Promise.all([
    db
      .select({
        id: categories.id,
        nameTh: categories.nameTh,
        nameJa: categories.nameJa,
        isActive: categories.isActive,
      })
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(categories.nameTh)),
    db
      .select({
        id: taxRates.id,
        nameTh: taxRates.nameTh,
        nameJa: taxRates.nameJa,
        ratePercentage: taxRates.ratePercentage,
        isActive: taxRates.isActive,
        isDefault: taxRates.isDefault,
      })
      .from(taxRates)
      .orderBy(desc(taxRates.ratePercentage)),
    db
      .select({ id: customerGroups.id, name: customerGroups.name })
      .from(customerGroups)
      .orderBy(asc(sql`lower(${customerGroups.name})`)),
  ]);
  // The rate a new product starts with: the default rate set on the Tax Rates
  // screen, or the first active rate if no default is set.
  const activeRates = taxRateRows.filter((rate) => rate.isActive);
  const defaultTaxRateId =
    (activeRates.find((rate) => rate.isDefault) ?? activeRates[0])?.id ?? "";

  return {
    categories: categoryRows,
    // Only what the form shows (the default flag is already folded into
    // `defaultTaxRateId`).
    taxRates: taxRateRows.map((rate) => ({
      id: rate.id,
      nameTh: rate.nameTh,
      nameJa: rate.nameJa,
      ratePercentage: rate.ratePercentage,
      isActive: rate.isActive,
    })),
    groups: groupRows,
    defaultTaxRateId,
  };
}

export async function createProduct(args: {
  input: ProductInput;
  groupPrices: GroupPriceInput[];
  openingQuantity: number;
  imagePath: string | null;
  actorId: string;
}): Promise<SaveProductResult> {
  const { input, groupPrices, openingQuantity, imagePath, actorId } = args;

  try {
    return await db.transaction(async (tx): Promise<SaveProductResult> => {
      if (!(await isTaxRateActive(tx, input.taxRateId))) {
        return { ok: false, error: "invalid_reference" };
      }
      const [created] = await tx
        .insert(products)
        .values({
          ...input,
          imagePath,
          stockQuantity: openingQuantity,
        })
        .returning({ id: products.id });

      if (groupPrices.length > 0) {
        await tx.insert(productGroupPrices).values(
          groupPrices.map((entry) => ({ productId: created.id, ...entry })),
        );
      }

      if (openingQuantity > 0) {
        await tx.insert(stockMovements).values({
          productId: created.id,
          quantityChange: openingQuantity,
          quantityAfter: openingQuantity,
          reason: "stock_in",
          note: "Opening stock",
          createdBy: actorId,
        });
      }

      const after = (await readSnapshot(tx, created.id))!;
      return {
        ok: true,
        before: null,
        after,
        openingStock: openingQuantity,
        replacedImagePath: null,
      };
    });
  } catch (error) {
    const known = toSaveError(error);
    if (known) return { ok: false, error: known };
    throw error;
  }
}

// `canEditPrices` false keeps the standard and special prices as they are, and
// `canEditCost` false keeps the cost price.
// `imagePath`: undefined keeps the photo, null removes it, a string replaces it.
export async function updateProduct(args: {
  id: string;
  input: ProductInput;
  groupPrices: GroupPriceInput[];
  canEditPrices: boolean;
  canEditCost: boolean;
  imagePath: string | null | undefined;
}): Promise<SaveProductResult> {
  const { id, input, groupPrices, canEditPrices, canEditCost, imagePath } = args;

  try {
    return await db.transaction(async (tx): Promise<SaveProductResult> => {
      const [locked] = await tx
        .select({ id: products.id, stock: products.stockQuantity })
        .from(products)
        .where(eq(products.id, id))
        .for("update");
      if (!locked) return { ok: false, error: "not_found" };
      if (!input.soldByWeight && !Number.isInteger(locked.stock)) {
        return { ok: false, error: "weight_has_decimal_stock" };
      }

      const before = (await readSnapshot(tx, id))!;
      if (
        input.taxRateId !== before.taxRateId &&
        !(await isTaxRateActive(tx, input.taxRateId))
      ) {
        return { ok: false, error: "invalid_reference" };
      }
      const { standardPrice, costPrice, ...fields } = input;

      await tx
        .update(products)
        .set({
          ...fields,
          ...(canEditPrices ? { standardPrice } : {}),
          ...(canEditCost ? { costPrice } : {}),
          ...(imagePath !== undefined ? { imagePath } : {}),
        })
        .where(eq(products.id, id));

      if (canEditPrices) {
        await tx
          .delete(productGroupPrices)
          .where(eq(productGroupPrices.productId, id));
        if (groupPrices.length > 0) {
          await tx.insert(productGroupPrices).values(
            groupPrices.map((entry) => ({ productId: id, ...entry })),
          );
        }
      }

      const after = (await readSnapshot(tx, id))!;
      return {
        ok: true,
        before,
        after,
        openingStock: 0,
        replacedImagePath:
          imagePath !== undefined && before.imagePath !== after.imagePath
            ? before.imagePath
            : null,
      };
    });
  } catch (error) {
    const known = toSaveError(error);
    if (known) return { ok: false, error: known };
    throw error;
  }
}
