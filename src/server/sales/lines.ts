import { toMilli } from "./calc";

// What the register sends for each cart line: a product, optionally one of its packs, and how many
// (packs when a pack is named, otherwise units or kg). There is never a price here.
export type LineRequest = { productId: string; packId?: string | null; quantity: number };

export type MergedLine = {
  key: string;
  productId: string;
  packId: string | null;
  // Thousandths, as typed (checked one request at a time so too many decimals can't be rounded away).
  milli: number;
  valid: boolean;
};

export const lineKey = (productId: string, packId: string | null | undefined) => `${productId}|${packId ?? ""}`;

// The same product and pack on two lines is one line; the same product with and without a pack is two.
export function mergeLines(lines: readonly LineRequest[]): MergedLine[] {
  const merged = new Map<string, MergedLine>();
  for (const line of lines) {
    const packId = line.packId ?? null;
    const key = lineKey(line.productId, packId);
    const milli = toMilli(line.quantity);
    const valid = milli !== null && milli >= 1;
    const existing = merged.get(key);
    if (existing) {
      existing.milli += milli ?? 0;
      existing.valid = existing.valid && valid;
    } else {
      merged.set(key, { key, productId: line.productId, packId, milli: milli ?? 0, valid });
    }
  }
  return [...merged.values()];
}

// Stock used by a line, in thousandths of the product's unit: a pack takes its contents.
export function stockMilli(line: { milli: number }, pack: { contents: number } | null): number {
  if (!pack) return line.milli;
  // Packs are whole (the quantity is a count), so this stays an exact whole number of thousandths.
  return (line.milli / 1000) * Math.round(pack.contents * 1000);
}
