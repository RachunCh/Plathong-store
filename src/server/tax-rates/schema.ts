import { z } from "zod";

const name = z.string().trim().min(1, "required").max(100, "too_long");

// Error messages are codes; the action turns them into bilingual text.
export const taxRateSchema = z.object({
  nameTh: name,
  nameJa: name,
  ratePercentage: z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, "invalid_rate")
    .refine((value) => Number(value) <= 100, "invalid_rate")
    .transform((value) => Number(value).toFixed(2)),
  isActive: z.boolean(),
});

export type TaxRateInput = z.infer<typeof taxRateSchema>;
