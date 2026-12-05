import { z } from "zod";

// Error messages are codes turned into bilingual text.
const displayName = z.string().trim().min(1, "required").max(100, "too_long");
const language = z.enum(["th", "ja"], "invalid_input");
const password = z
  .string()
  .min(12, "password_too_short")
  .max(72, "too_long");

export const createUserSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "too_long")
    .pipe(z.email("invalid_email")),
  displayName,
  roleId: z.uuid("invalid_role"),
  preferredLanguage: language,
  password,
});

export const updateUserSchema = z.object({
  displayName,
  roleId: z.uuid("invalid_role"),
  preferredLanguage: language,
  isActive: z.boolean(),
});

// Users edit only their name and language on their own account.
export const updateSelfSchema = updateUserSchema.pick({
  displayName: true,
  preferredLanguage: true,
});

export const resetPasswordSchema = z
  .object({ password, confirm: z.string() })
  .refine((value) => value.password === value.confirm, {
    path: ["confirm"],
    message: "password_mismatch",
  });

export type CreateUserInput = z.output<typeof createUserSchema>;
export type UpdateUserInput = z.output<typeof updateUserSchema>;
