import { type SQL, or, sql } from "drizzle-orm";
import { productPacks, products } from "@/db/schema";

// Matching ignores case, spaces, and full-width/half-width differences on both
// the typed text and the stored values.
export function normalizeQuery(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

const fold = (column: unknown) =>
  sql`replace(lower(normalize(${column}, NFKC)), ' ', '')`;

export function productSearchCondition(query: string): SQL | undefined {
  const normalized = normalizeQuery(query);
  if (!normalized) return undefined;
  const pattern = `%${escapeLike(normalized)}%`;

  return or(
    sql`${fold(products.sku)} like ${pattern}`,
    sql`${fold(products.barcode)} like ${pattern}`,
    sql`${fold(products.nameTh)} like ${pattern}`,
    sql`${fold(products.nameJa)} like ${pattern}`,
  );
}

// The register also finds a product by the barcode of its pack.
export function saleSearchCondition(query: string): SQL | undefined {
  const base = productSearchCondition(query);
  if (!base) return undefined;
  const pattern = `%${escapeLike(normalizeQuery(query))}%`;
  return or(
    base,
    sql`exists (select 1 from ${productPacks} where ${productPacks.productId} = ${products.id} and ${fold(productPacks.barcode)} like ${pattern})`,
  );
}
