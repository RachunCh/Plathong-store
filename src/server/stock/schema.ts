import { z } from "zod";

// Error messages are codes turned into bilingual text.
const wholeNumber = (code: string, min: number) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,7}$/, code)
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
  quantity: wholeNumber("invalid_stock_quantity", 1),
  note,
});

export const adjustmentSchema = z.object({
  mode: z.literal("adjustment"),
  quantity: wholeNumber("invalid_quantity", 0),
  note: note.refine((value) => value !== null, "note_required"),
});

// The most one product can hold (a sanity limit).
export const MAX_STOCK = 100_000_000;

export type StockMode = "stock_in" | "adjustment";
