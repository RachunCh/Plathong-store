import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getFormOptions, suggestNextSku } from "@/server/products/service";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "Add product" };

export default async function NewProductPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  // A new product needs a price, so it needs both permissions.
  if (!hasPermission(user, "product.manage") || !hasPermission(user, "product.price.edit") || !hasPermission(user, "product.cost.edit")) {
    return <NoAccess lang={lang} />;
  }

  const canEditCost = hasPermission(user, "product.cost.edit");
  const [options, suggestedSku] = await Promise.all([
    getFormOptions(),
    suggestNextSku(),
  ]);
  return (
    <ProductForm
      // Next keeps a page you already opened in memory and reuses its form; a new key
      // makes the form start fresh when the default tax rate or the lists changed.
      key={JSON.stringify([options.defaultTaxRateId, options.categories, options.taxRates, options.groups, options.packNames])}
      lang={lang}
      options={options}
      canEditPrices
      canViewCost={canEditCost || hasPermission(user, "product.cost.view")}
      canEditCost={canEditCost}
      suggestedSku={suggestedSku}
    />
  );
}
