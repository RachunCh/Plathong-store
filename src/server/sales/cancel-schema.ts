import { z } from "zod";

// A reason is always required: it is what the owner reads later. Error messages are codes
// turned into bilingual text.
export const cancelSchema = z.object({
  reason: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, "required").max(500, "too_long")),
});
