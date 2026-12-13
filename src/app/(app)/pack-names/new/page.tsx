import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { PackNameForm } from "../pack-name-form";

export const metadata: Metadata = { title: "Add pack name" };

export default async function NewPackNamePage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;
  return <PackNameForm lang={lang} />;
}
