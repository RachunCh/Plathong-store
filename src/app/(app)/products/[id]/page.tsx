import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getFormOptions, getProduct } from "@/server/products/service";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "Edit product" };

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const [product, options] = await Promise.all([getProduct(id), getFormOptions()]);
  if (!product) notFound();

  const canEditCost = hasPermission(user, "product.cost.edit");
  const canViewCost = canEditCost || hasPermission(user, "product.cost.view");

  // Only what the form shows is sent to the browser; the cost price is left out
  // entirely for users who may not see it.
  const formProduct = {
    id: product.id,
    sku: product.sku,
    barcode: product.barcode,
    nameTh: product.nameTh,
    nameJa: product.nameJa,
    categoryId: product.categoryId,
    taxRateId: product.taxRateId,
    standardPrice: product.standardPrice,
    ...(canViewCost ? { costPrice: product.costPrice } : {}),
    stockQuantity: product.stockQuantity,
    lowStockThreshold: product.lowStockThreshold,
    soldByWeight: product.soldByWeight,
    isActive: product.isActive,
    imageUrl: product.imageUrl,
    groupPrices: product.groupPrices,
    pack: product.pack,
  };

  return (
    <ProductForm
      key={product.updatedAt}
      lang={lang}
      product={formProduct}
      options={options}
      canEditPrices={hasPermission(user, "product.price.edit")}
      canViewCost={canViewCost}
      canEditCost={canEditCost}
    />
  );
}
