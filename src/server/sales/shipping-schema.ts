import { z } from "zod";
import { CARRIERS } from "./delivery";

export const SHIPPING_STATUSES = ["preparing", "shipped", "delivered"] as const;

// Tracking numbers are digits (Yamato, Sagawa) or letters and digits (Japan Post), often
// typed with spaces or hyphens or in full-width characters. Empty means not known yet.
export function normalizeTrackingNumber(value: string): string | null | undefined {
  const compact = value.normalize("NFKC").replace(/\s+/g, "").toUpperCase();
  if (compact === "") return null;
  return /^[A-Z0-9-]{1,40}$/.test(compact) ? compact : undefined;
}

// Error messages are codes turned into bilingual text.
export const shippingSchema = z.object({
  carrier: z.enum(CARRIERS, "required"),
  trackingNumber: z.string().transform((value, context) => {
    const tracking = normalizeTrackingNumber(value);
    if (tracking === undefined) context.addIssue({ code: "custom", message: "invalid_tracking_number" });
    return tracking ?? null;
  }),
  deliveryStatus: z.enum(SHIPPING_STATUSES, "invalid_shipping_status"),
});

export type ShippingInput = z.output<typeof shippingSchema>;
