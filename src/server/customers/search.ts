import { type SQL, or, sql } from "drizzle-orm";
import { customers } from "@/db/schema";
import { normalizePhone } from "./schema";

// Same matching rules as products: ignore case, spaces and full-width digits.
export function normalizeQuery(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function customerSearchCondition(query: string): SQL | undefined {
  const normalized = normalizeQuery(query);
  if (!normalized) return undefined;
  const namePattern = `%${escapeLike(normalized)}%`;
  const phone = normalizePhone(query);

  const conditions = [
    sql`replace(lower(normalize(${customers.name}, NFKC)), ' ', '') like ${namePattern}`,
  ];
  if (phone.length >= 2 && /^\+?\d+$/.test(phone)) {
    conditions.push(sql`${customers.phone} like ${`%${escapeLike(phone)}%`}`);
  }
  return or(...conditions);
}
