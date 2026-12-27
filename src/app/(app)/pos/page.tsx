import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listActiveRatePercentages } from "@/server/tax-rates/service";
import { Register } from "./register";

export const metadata: Metadata = { title: "POS" };

export default async function PosPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "sale.create")) return <NoAccess lang={lang} />;
  // A new key on every visit, so opening POS again always starts an empty cart, never the last "sale done" screen.
  return <Register key={renderKey()} lang={lang} discountRates={await listActiveRatePercentages()} canPickCustomer={hasPermission(user, "customer.view")} canCancel={hasPermission(user, "sale.cancel")} canGiveFree={hasPermission(user, "sale.free")} />;
}
