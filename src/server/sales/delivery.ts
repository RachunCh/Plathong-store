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

// The parcels of a home delivery: how many (at most 20), and for each its type, its delivery fee and, for
// cool and freeze, an additional fee. All tax-included yen at the standard 10% rate. The order here is the
// order the parcels are listed on the delivery note.
export const PARCEL_KINDS = ["freeze", "cool", "normal"] as const;
export type ParcelKind = (typeof PARCEL_KINDS)[number];
export const MAX_PARCELS = 20;

export const PARCEL_NAMES: Record<ParcelKind, { th: string; ja: string; en: string }> = {
  freeze: { th: "แช่แข็ง", ja: "冷凍", en: "Freeze" },
  cool: { th: "แช่เย็น", ja: "冷蔵", en: "Cool" },
  normal: { th: "ทั่วไป", ja: "常温", en: "Normal" },
};

export type Parcel = { kind: ParcelKind; deliveryFee: number; extraFee: number | null };
// What a request carries: a normal parcel may leave the additional fee out.
export type ParcelInput = { kind: ParcelKind; deliveryFee: number; extraFee?: number | null };

// Only cool and freeze parcels have an additional fee.
export const parcelHasExtraFee = (kind: ParcelKind) => kind !== "normal";

// One block per type that is present (freeze, cool, normal), with its parcels merged: parcels of the same
// type with the same fees are one row with a count (2 parcels at ¥600 = one row "2 x 600").
export type ParcelGroup = { kind: ParcelKind; count: number; rows: { deliveryFee: number; extraFee: number | null; count: number }[] };

export function groupParcels(parcels: readonly Parcel[]): ParcelGroup[] {
  return PARCEL_KINDS.flatMap((kind): ParcelGroup[] => {
    const own = parcels.filter((parcel) => parcel.kind === kind);
    if (own.length === 0) return [];
    const rows: ParcelGroup["rows"] = [];
    for (const parcel of own) {
      const found = rows.find((row) => row.deliveryFee === parcel.deliveryFee && row.extraFee === parcel.extraFee);
      if (found) found.count += 1;
      else rows.push({ deliveryFee: parcel.deliveryFee, extraFee: parcel.extraFee, count: 1 });
    }
    return [{ kind, count: own.length, rows }];
  });
}

// What the parcels add up to in yen (both fees of each).
export const parcelsTotal = (parcels: readonly Parcel[]) => parcels.reduce((sum, parcel) => sum + parcel.deliveryFee + (parcel.extraFee ?? 0), 0);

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
