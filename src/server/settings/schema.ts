import { z } from "zod";
import { normalizePhone, normalizePostalCode } from "@/server/customers/schema";

const text = (max: number) => z.string().trim().min(1, "required").max(max, "too_long");

// "T9-0400-0105-5774", "t9040001055774" and full-width characters all become
// "T9040001055774". Empty means the store has no number (yet).
export function normalizeTNumber(value: string): string | null {
  const compact = value.normalize("NFKC").replace(/[\s\-‐‑–ー−]/g, "").toUpperCase();
  return /^T\d{13}$/.test(compact) ? compact : null;
}

// Error messages are codes turned into bilingual text.
export const storeSettingsSchema = z.object({
  companyNameJa: text(100),
  companyNameEn: text(100),
  postalCode: z
    .string()
    .trim()
    .transform((value, context) => {
      const postal = normalizePostalCode(value);
      if (!postal) context.addIssue({ code: "custom", message: "invalid_postal_code" });
      return postal ?? "";
    }),
  addressJa: text(300),
  addressEn: text(300),
  phone: z
    .string()
    .transform(normalizePhone)
    .pipe(z.string().regex(/^\+?\d{8,15}$/, "invalid_phone")),
  email: z
    .string()
    .trim()
    .max(200, "too_long")
    .refine((value) => value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "invalid_email")
    .transform((value) => (value === "" ? null : value)),
  tNumber: z
    .string()
    .trim()
    .transform((value, context) => {
      if (value === "") return null;
      const normalized = normalizeTNumber(value);
      if (!normalized) context.addIssue({ code: "custom", message: "invalid_t_number" });
      return normalized;
    }),
});

export type StoreSettingsInput = z.output<typeof storeSettingsSchema>;
