import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sales } from "@/db/schema";
import type { Carrier } from "./delivery";
import type { ShippingInput } from "./shipping-schema";

// What the shipping screen shows.
export type ShippingDetail = {
  id: string;
  receiptNumber: string;
  status: "completed" | "cancelled";
  isDelivery: boolean;
  recipientName: string | null;
  postalCode: string | null;
  address: string | null;
  carrier: Carrier | null;
  trackingNumber: string | null;
  deliveryStatus: "preparing" | "shipped" | "delivered" | null;
};

export async function getShippingDetail(id: string): Promise<ShippingDetail | null> {
  const [row] = await db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      status: sales.status,
      fulfillment: sales.fulfillment,
      recipientName: sales.deliveryName,
      postalCode: sales.deliveryPostalCode,
      address: sales.deliveryAddress,
      carrier: sales.carrier,
      trackingNumber: sales.trackingNumber,
      deliveryStatus: sales.deliveryStatus,
    })
    .from(sales)
    .where(eq(sales.id, id));
  if (!row) return null;
  const { fulfillment, ...rest } = row;
  return {
    ...rest,
    status: row.status as ShippingDetail["status"],
    isDelivery: fulfillment === "delivery",
    carrier: row.carrier as Carrier | null,
    deliveryStatus: row.deliveryStatus as ShippingDetail["deliveryStatus"],
  };
}

type Shipping = { carrier: string | null; trackingNumber: string | null; deliveryStatus: string | null };

export type UpdateShippingResult =
  | { ok: true; before: Shipping; after: Shipping }
  | { ok: false; error: "not_found" | "sale_not_delivery" | "sale_already_cancelled" };

// Records where a delivery is. The times it shipped and arrived are kept when the status
// moves forward and cleared when it is corrected backwards.
export async function updateShipping(
  id: string,
  input: ShippingInput,
  now = new Date(),
): Promise<UpdateShippingResult> {
  return db.transaction(async (tx): Promise<UpdateShippingResult> => {
    const [sale] = await tx
      .select({
        status: sales.status,
        fulfillment: sales.fulfillment,
        carrier: sales.carrier,
        trackingNumber: sales.trackingNumber,
        deliveryStatus: sales.deliveryStatus,
        shippedAt: sales.shippedAt,
        deliveredAt: sales.deliveredAt,
      })
      .from(sales)
      .where(eq(sales.id, id))
      .for("update");
    if (!sale) return { ok: false, error: "not_found" };
    if (sale.fulfillment !== "delivery") return { ok: false, error: "sale_not_delivery" };
    if (sale.status === "cancelled") return { ok: false, error: "sale_already_cancelled" };

    const status = input.deliveryStatus;
    await tx
      .update(sales)
      .set({
        carrier: input.carrier,
        trackingNumber: input.trackingNumber,
        deliveryStatus: status,
        shippedAt: status === "preparing" ? null : (sale.shippedAt ?? now),
        deliveredAt: status === "delivered" ? (sale.deliveredAt ?? now) : null,
      })
      .where(eq(sales.id, id));

    return {
      ok: true,
      before: { carrier: sale.carrier, trackingNumber: sale.trackingNumber, deliveryStatus: sale.deliveryStatus },
      after: { carrier: input.carrier, trackingNumber: input.trackingNumber, deliveryStatus: status },
    };
  });
}
