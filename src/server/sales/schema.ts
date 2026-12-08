import { z } from "zod";
import { MAX_LINES, MAX_QUANTITY, MAX_SUBTOTAL } from "./calc";

// What the register sends to pay. It never contains a price or a total: those are worked
// out on the server. Further rules (stock, decimals ...) are checked there too.
export const checkoutSchema = z.object({
  requestId: z.uuid(),
  lines: z
    .array(z.object({ productId: z.uuid(), quantity: z.number().positive().max(MAX_QUANTITY) }))
    .min(1)
    .max(MAX_LINES),
  customerId: z.uuid().nullable(),
  discount: z.discriminatedUnion("type", [
    z.object({ type: z.literal("none") }),
    z.object({ type: z.literal("amount"), value: z.number().int().min(1).max(MAX_SUBTOTAL) }),
    z.object({ type: z.literal("percent"), value: z.number().int().min(1).max(100) }),
  ]),
  payment: z.discriminatedUnion("method", [
    z.object({ method: z.literal("cash"), cashReceived: z.number().int().min(0).max(MAX_SUBTOTAL * 10) }),
    z.object({ method: z.literal("bank_transfer") }),
  ]),
});

export type CheckoutRequest = z.infer<typeof checkoutSchema>;
