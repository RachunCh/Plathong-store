import { z } from "zod";

// Error messages are codes turned into bilingual text.
// A quantity may have up to 3 decimals (for products sold by weight); whether a product
// accepts decimals is checked against the product itself in the service.
export const QUANTITY_PATTERN = /^\d{1,7}(\.\d{1,3})?$/;

export const roundQuantity = (value: number) => Math.round(value * 1000) / 1000;

const quantityNumber = (code: string, min: number) =>
  z
    .string()
    .trim()
    .regex(QUANTITY_PATTERN, code)
    .transform(Number)
    .refine((value) => value >= min, code);

const note = z
  .string()
  .trim()
  .max(500, "too_long")
  .transform((value) => (value === "" ? null : value));

// Stock in adds `quantity` to the stock. An adjustment sets the stock to the
// quantity that was counted, and always needs a reason.
export const stockInSchema = z.object({
  mode: z.literal("stock_in"),
  quantity: quantityNumber("invalid_stock_quantity", 0.001),
  note,
});

export const adjustmentSchema = z.object({
  mode: z.literal("adjustment"),
  quantity: quantityNumber("invalid_quantity", 0),
  note: note.refine((value) => value !== null, "note_required"),
});

// The most one product can hold (a sanity limit).
export const MAX_STOCK = 100_000_000;

export type StockMode = "stock_in" | "adjustment";
