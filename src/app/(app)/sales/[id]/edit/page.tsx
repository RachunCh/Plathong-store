import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { loadEditableOrder } from "@/server/sales/edit-load";
import { listActiveRatePercentages } from "@/server/tax-rates/service";
import { Register } from "../../../pos/register";

export const metadata: Metadata = { title: "Edit order" };

// The items of a cash-on-delivery order that has not shipped, changed in the register.
export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "sale.edit")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const order = await loadEditableOrder(id);
  // Not an editable order (a pickup, shipped, cancelled ...): there is nothing to edit.
  if (!order) notFound();

  return (
    <Register
      key={`${id}:${order.revision}`}
      lang={lang}
      discountRates={await listActiveRatePercentages()}
      edit={order}
      canPickCustomer={false}
      canCancel={false}
      canGiveFree={hasPermission(user, "sale.free")}
    />
  );
}
