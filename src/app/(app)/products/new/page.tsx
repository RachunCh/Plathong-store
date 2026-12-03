import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getFormOptions } from "@/server/products/service";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "Add product" };

export default async function NewProductPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  // A new product needs a price, so it needs both permissions.
  if (!hasPermission(user, "product.manage") || !hasPermission(user, "product.price.edit")) {
    return <NoAccess lang={lang} />;
  }

  const options = await getFormOptions();
  return <ProductForm lang={lang} options={options} canEditPrices />;
}
