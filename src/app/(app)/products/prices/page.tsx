import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { PricesForm } from "./prices-form";

export const metadata: Metadata = { title: "Prices & tax" };

export default async function ProductPricesPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.price.edit")) return <NoAccess lang={lang} />;
  // A new key on every visit, so the page never comes back showing the result of the last update.
  return <PricesForm key={renderKey()} lang={lang} />;
}
