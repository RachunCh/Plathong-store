import { normalizePhone, normalizePostalCode } from "@/server/customers/schema";

// Pure rules for delivery orders (no database), shared by the checkout, the quote and the
// tests.

export const CARRIERS = ["yamato", "sagawa", "japan_post", "other"] as const;
export type Carrier = (typeof CARRIERS)[number];

export const CARRIER_NAMES: Record<Carrier, { th: string; ja: string; en: string }> = {
  yamato: { th: "ยามาโตะ", ja: "ヤマト運輸（クロネコヤマト）", en: "Yamato" },
  sagawa: { th: "ซากาวะ", ja: "佐川急便", en: "Sagawa" },
  japan_post: { th: "ไปรษณีย์ญี่ปุ่น", ja: "日本郵便", en: "Japan Post" },
  other: { th: "อื่น ๆ", ja: "その他", en: "Other" },
};

// Delivery charges typed in at the register, each at the standard 10% rate.
export const FEE_CODES = ["shipping", "cool", "cod"] as const;
export type FeeCode = (typeof FEE_CODES)[number];

export const FEE_NAMES: Record<FeeCode, { th: string; ja: string; en: string }> = {
  shipping: { th: "ค่าจัดส่ง", ja: "送料", en: "Shipping" },
  cool: { th: "ค่าบริการแช่เย็น", ja: "クール料金", en: "Cool delivery" },
  cod: { th: "ค่าบริการเก็บเงินปลายทาง", ja: "代引き手数料", en: "COD fee" },
};

export const FEE_TAX_RATE = 10;

// The phone is optional (some cash-on-delivery customers have none): empty means "no phone".
export type Recipient = { name: string; phone: string; postalCode: string; address: string };

export type RecipientField = "name" | "phone" | "postalCode" | "address";

// Which recipient details are missing or malformed (empty list = all good).
export function recipientProblems(input: Recipient): RecipientField[] {
  const problems: RecipientField[] = [];
  const name = input.name.trim();
  if (name.length < 1 || name.length > 100) problems.push("name");
  const phone = normalizePhone(input.phone);
  if (phone !== "" && !/^\+?\d{8,15}$/.test(phone)) problems.push("phone");
  if (!normalizePostalCode(input.postalCode)) problems.push("postalCode");
  const address = input.address.trim();
  if (address.length < 1 || address.length > 300) problems.push("address");
  return problems;
}

// Clean, checked recipient details, or null when anything is missing or malformed.
export function cleanRecipient(input: Recipient): Recipient | null {
  // Names and addresses are kept exactly as typed (normalizing would alter Thai text).
  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const postalCode = normalizePostalCode(input.postalCode);
  const address = input.address.trim();
  if (name.length < 1 || name.length > 100) return null;
  if (phone !== "" && !/^\+?\d{8,15}$/.test(phone)) return null;
  if (!postalCode) return null;
  if (address.length < 1 || address.length > 300) return null;
  return { name, phone, postalCode, address };
}
