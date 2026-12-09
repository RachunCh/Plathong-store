import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getShippingDetail } from "@/server/sales/shipping";
import { ShippingForm } from "./shipping-form";

export const metadata: Metadata = { title: "Shipping" };

export default async function ShippingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "sale.create")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const sale = await getShippingDetail(id);
  // A pickup has nothing to ship and a cancelled sale can't change.
  if (!sale || !sale.isDelivery || sale.status === "cancelled" || !sale.carrier || !sale.deliveryStatus) notFound();

  const { id: saleId, receiptNumber, recipientName, postalCode, address, carrier, trackingNumber, deliveryStatus } = sale;
  return (
    <ShippingForm
      key={`${carrier}|${trackingNumber}|${deliveryStatus}`}
      lang={lang}
      sale={{ id: saleId, receiptNumber, recipientName, postalCode, address, carrier, trackingNumber, deliveryStatus }}
    />
  );
}
