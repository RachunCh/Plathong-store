import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { CategoryForm } from "../category-form";

export const metadata: Metadata = { title: "Add category" };

export default async function NewCategoryPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;
  return <CategoryForm lang={lang} />;
}
