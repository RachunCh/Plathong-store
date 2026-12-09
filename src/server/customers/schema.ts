import { z } from "zod";

// Phone numbers are stored without spaces, hyphens or brackets (full-width
// digits become normal digits), so the same number always matches itself.
export function normalizePhone(value: string): string {
  return value.normalize("NFKC").replace(/[\s\-().]/g, "");
}

// "2900051", "290-0051", full-width digits and a long dash all become "290-0051".
export function normalizePostalCode(value: string): string | null {
  const digits = value.normalize("NFKC").replace(/[\s\-‐‑–ー−]/g, "");
  return /^\d{7}$/.test(digits) ? `${digits.slice(0, 3)}-${digits.slice(3)}` : null;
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
  // Optional delivery address, filled in at the register when a delivery is chosen.
  postalCode: z
    .string()
    .trim()
    .transform((value, context) => {
      if (value === "") return null;
      const postal = normalizePostalCode(value);
      if (!postal) context.addIssue({ code: "custom", message: "invalid_postal_code" });
      return postal;
    }),
  address: z
    .string()
    .trim()
    .max(300, "too_long")
    .transform((value) => (value === "" ? null : value)),
  note: z
    .string()
    .trim()
    .max(500, "too_long")
    .transform((value) => (value === "" ? null : value)),
  isActive: z.boolean(),
});

export type CustomerInput = z.output<typeof customerSchema>;
