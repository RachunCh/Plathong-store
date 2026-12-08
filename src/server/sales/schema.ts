import { z } from "zod";
import { MAX_LINES, MAX_QUANTITY, MAX_SUBTOTAL } from "./calc";

// What the register sends to pay. It never contains a price or a total: those are worked
// out on the server. Further rules (stock, decimals ...) are checked there too.
const lines = z
  .array(z.object({ productId: z.uuid(), quantity: z.number().positive().max(MAX_QUANTITY) }))
  .max(MAX_LINES);

const discount = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("amount"), value: z.number().int().min(1).max(MAX_SUBTOTAL) }),
  z.object({ type: z.literal("percent"), value: z.number().int().min(1).max(100) }),
]);

// What the register sends to ask for the prices of the cart (nothing is saved).
export const quoteSchema = z.object({
  lines,
  customerId: z.uuid().nullable(),
  discount,
});

export const checkoutSchema = z.object({
  requestId: z.uuid(),
  lines: lines.min(1),
  customerId: z.uuid().nullable(),
  discount,
  payment: z.discriminatedUnion("method", [
    z.object({ method: z.literal("cash"), cashReceived: z.number().int().min(0).max(MAX_SUBTOTAL * 10) }),
    z.object({ method: z.literal("bank_transfer") }),
  ]),
});

export type CheckoutRequest = z.infer<typeof checkoutSchema>;
