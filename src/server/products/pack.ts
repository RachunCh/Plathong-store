import { z } from "zod";
import { type GroupPriceInput, parseGroupPrices } from "./schema";

// The product's pack: one fixed bundle (Box of 10, Bag of 0.25 kg) sold at its own price.
export type PackInput = {
  packNameId: string;
  // In the product's own unit: pieces, or kg for a product sold by weight.
  contents: number;
  price: number;
  barcode: string | null;
  groupPrices: GroupPriceInput[];
};

export const PACK_FIELDS = ["packNameId", "packContents", "packPrice", "packBarcode"] as const;
export const PACK_GROUP_PREFIX = "packGroupPrice:";

type PackErrorCode = "required" | "invalid_pack_contents" | "invalid_pack_name" | "invalid_price" | "invalid_barcode" | "too_long";

// Whole pieces (2 or more: a pack of 1 is just the product), or kg with up to 3 decimals.
export function parseContents(value: string, soldByWeight: boolean): number | null {
  const trimmed = value.trim();
  if (soldByWeight) {
    if (!/^\d{1,4}(\.\d{1,3})?$/.test(trimmed)) return null;
    const number = Number(trimmed);
    return number > 0 ? number : null;
  }
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const number = Number(trimmed);
  return number >= 2 ? number : null;
}

// Reads the pack fields of the product form. Nothing filled in means "no pack"; a half-filled
// pack is refused with a message per missing field.
export function parsePack(
  formData: FormData,
  soldByWeight: boolean,
): { pack: PackInput | null; errors: Record<string, PackErrorCode>; values: Record<string, string> } {
  const read = (name: string, max: number) => String(formData.get(name) ?? "").slice(0, max).trim();
  const values: Record<string, string> = {
    packNameId: read("packNameId", 60),
    packContents: read("packContents", 20),
    packPrice: read("packPrice", 20),
    packBarcode: read("packBarcode", 100),
  };
  for (const [key, value] of formData.entries()) {
    if (key.startsWith(PACK_GROUP_PREFIX) && typeof value === "string") values[key] = value.slice(0, 20);
  }

  if (PACK_FIELDS.every((field) => values[field] === "")) return { pack: null, errors: {}, values };

  const errors: Record<string, PackErrorCode> = {};
  if (values.packNameId === "") errors.packNameId = "required";
  else if (!z.uuid().safeParse(values.packNameId).success) errors.packNameId = "invalid_pack_name";

  const contents = values.packContents === "" ? null : parseContents(values.packContents, soldByWeight);
  if (values.packContents === "") errors.packContents = "required";
  else if (contents === null) errors.packContents = "invalid_pack_contents";

  const priceMatch = /^\d{1,8}$/.test(values.packPrice) && Number(values.packPrice) > 0;
  if (values.packPrice === "") errors.packPrice = "required";
  else if (!priceMatch) errors.packPrice = "invalid_price";

  if (values.packBarcode.length > 32) errors.packBarcode = "too_long";
  else if (!/^[A-Za-z0-9]*$/.test(values.packBarcode)) errors.packBarcode = "invalid_barcode";

  const groups = parseGroupPrices(formData, PACK_GROUP_PREFIX);
  for (const key of Object.keys(groups.errors)) errors[key] = "invalid_price";

  if (Object.keys(errors).length > 0 || contents === null) return { pack: null, errors, values };
  return {
    pack: {
      packNameId: values.packNameId,
      contents,
      price: Number(values.packPrice),
      barcode: values.packBarcode === "" ? null : values.packBarcode,
      groupPrices: groups.prices,
    },
    errors,
    values,
  };
}
