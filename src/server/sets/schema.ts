import { z } from "zod";

const name = z.string().trim().min(1, "required").max(200, "too_long");

export const MAX_SET_ITEMS = 50;
export const MAX_SET_QUANTITY = 99;
const MAX_PRICE = 99_999_999;

// One product in a set: how many of it one set holds, and its tax-included price inside the set (per unit).
const item = z.object({
  productId: z.uuid(),
  quantity: z.number().int("set_invalid_quantity").min(1, "set_invalid_quantity").max(MAX_SET_QUANTITY, "set_invalid_quantity"),
  price: z.number().int("invalid_price").min(1, "invalid_price").max(MAX_PRICE, "invalid_price"),
});

export const setSchema = z.object({
  id: z.uuid().nullable().optional(),
  nameTh: name,
  nameJa: name,
  isActive: z.boolean(),
  items: z
    .array(item)
    .min(1, "set_empty")
    .max(MAX_SET_ITEMS, "set_too_many")
    .refine((items) => new Set(items.map((entry) => entry.productId)).size === items.length, "set_duplicate_product"),
});

export type SetInput = z.output<typeof setSchema>;
