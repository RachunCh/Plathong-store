import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getCategory } from "@/server/categories/service";
import { CategoryForm } from "../category-form";

export const metadata: Metadata = { title: "Edit category" };

export default async function EditCategoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const category = await getCategory(id);
  if (!category) notFound();

  // Only what the form shows is sent to the browser.
  return (
    <CategoryForm
      key={category.updatedAt}
      lang={lang}
      category={{
        id: category.id,
        nameTh: category.nameTh,
        nameJa: category.nameJa,
        sortOrder: category.sortOrder,
        isActive: category.isActive,
      }}
    />
  );
}
