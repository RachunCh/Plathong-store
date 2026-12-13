import { z } from "zod";

const name = z.string().trim().min(1, "required").max(200, "too_long");

// Whole yen, above zero. Error messages are codes turned into bilingual text.
const price = z
  .string()
  .trim()
  .regex(/^\d{1,8}$/, "invalid_price")
  .transform(Number)
  .refine((value) => value > 0, "invalid_price");

// Whole yen, 0 or more, and REQUIRED: the Owner's profit report is worked out from it. (0 is
// allowed, for gifts and products given away.)
const cost = z
  .string()
  .trim()
  .min(1, "required")
  .regex(/^\d{1,8}$/, "invalid_cost")
  .transform(Number);

// Empty means 0.
const quantity = z
  .string()
  .trim()
  .transform((value) => (value === "" ? "0" : value))
  .pipe(z.string().regex(/^\d{1,7}$/, "invalid_quantity").transform(Number));

// The opening quantity may have up to 3 decimals; the action checks that only a product
// sold by weight uses them.
export const openingQuantitySchema = z
  .string()
  .trim()
  .transform((value) => (value === "" ? "0" : value))
  .pipe(z.string().regex(/^\d{1,7}(\.\d{1,3})?$/, "invalid_quantity").transform(Number));

export const productSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(1, "required")
    .max(40, "too_long")
    .regex(/^[A-Za-z0-9._\-/]+$/, "invalid_sku")
    .transform((value) => value.toUpperCase()),
  barcode: z
    .string()
    .trim()
    .max(32, "too_long")
    .regex(/^[A-Za-z0-9]*$/, "invalid_barcode")
    .transform((value) => (value === "" ? null : value)),
  nameTh: name,
  nameJa: name,
  categoryId: z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : value))
    .pipe(z.uuid("invalid_reference").nullable()),
  taxRateId: z.uuid("invalid_reference"),
  standardPrice: price,
  costPrice: cost,
  lowStockThreshold: quantity,
  soldByWeight: z.boolean().default(false),
  isActive: z.boolean(),
});

export type ProductInput = z.output<typeof productSchema>;

export type GroupPriceInput = { customerGroupId: string; price: number };

// Special prices arrive as `groupPrice:<groupId>` fields; an empty field means
// "use the standard price".
export function parseGroupPrices(formData: FormData, prefix = "groupPrice:"): {
  prices: GroupPriceInput[];
  errors: Record<string, "invalid_price" | "invalid_reference">;
} {
  const prices: GroupPriceInput[] = [];
  const errors: Record<string, "invalid_price" | "invalid_reference"> = {};

  for (const [key, value] of formData.entries()) {
    if (!key.startsWith(prefix) || typeof value !== "string") continue;
    const groupId = key.slice(prefix.length);
    if (!z.uuid().safeParse(groupId).success) continue;
    if (value.trim() === "") continue;

    const parsed = price.safeParse(value);
    if (!parsed.success) errors[key] = "invalid_price";
    else prices.push({ customerGroupId: groupId, price: parsed.data });
  }
  return { prices, errors };
}

export const categorySchema = z.object({
  nameTh: name,
  nameJa: name,
  isActive: z.boolean(),
});

export type CategoryInput = z.output<typeof categorySchema>;
