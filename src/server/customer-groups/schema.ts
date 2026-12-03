import { z } from "zod";

export const customerGroupSchema = z.object({
  name: z.string().trim().min(1, "required").max(60, "too_long"),
});

export type CustomerGroupInput = z.infer<typeof customerGroupSchema>;
