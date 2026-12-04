import { z } from "zod";

// Phone numbers are stored without spaces, hyphens or brackets (full-width
// digits become normal digits), so the same number always matches itself.
export function normalizePhone(value: string): string {
  return value.normalize("NFKC").replace(/[\s\-().]/g, "");
}

// Error messages are codes turned into bilingual text.
export const customerSchema = z.object({
  name: z.string().trim().min(1, "required").max(100, "too_long"),
  phone: z
    .string()
    .transform(normalizePhone)
    .pipe(
      z
        .string()
        .regex(/^(\+?\d{8,15})?$/, "invalid_phone")
        .transform((value) => (value === "" ? null : value)),
    ),
  customerGroupId: z.uuid("invalid_group"),
  note: z
    .string()
    .trim()
    .max(500, "too_long")
    .transform((value) => (value === "" ? null : value)),
  isActive: z.boolean(),
});

export type CustomerInput = z.output<typeof customerSchema>;
