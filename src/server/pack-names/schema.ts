import { z } from "zod";

const name = z
  .string()
  .trim()
  .min(1, "required")
  .max(200, "too_long");

export const packNameSchema = z.object({
  nameTh: name,
  nameJa: name,
  isActive: z.boolean(),
});

export type PackNameInput = z.output<typeof packNameSchema>;
