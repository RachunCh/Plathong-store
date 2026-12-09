// Quantities typed at the register. A normal product is counted in whole pieces; a product
// sold by weight is weighed in kg, up to 3 decimals (0.786), and the price is per kg.

const TERM = /^\d{1,4}(\.\d{1,3})?$/;
const MAX_MILLI = 9999 * 1000;

// "12", "0.786": up to 4 whole digits and 3 decimals, above zero. Full-width digits are fine.
export function parseQuantity(value: string): number | null {
  const normalized = value.normalize("NFKC").trim();
  if (!TERM.test(normalized)) return null;
  const number = Number(normalized);
  return number > 0 ? number : null;
}

// A weight, or several weights added together: "0.435" or "0.435 + 0.52" (two bags of the
// same vegetable). The sum is worked out in thousandths of a kg, so there is no rounding
// error, and must stay within 9,999 kg.
export function parseWeight(value: string): number | null {
  const terms = value.normalize("NFKC").replace(/\s+/g, "").split("+");
  let milli = 0;
  for (const term of terms) {
    const weight = parseQuantity(term);
    if (weight === null) return null;
    milli += Math.round(weight * 1000);
  }
  return milli > 0 && milli <= MAX_MILLI ? milli / 1000 : null;
}

// True when the text is a sum such as "0.435+0.52" (so the total can be shown next to it).
export const isWeightSum = (value: string) => value.normalize("NFKC").includes("+");
