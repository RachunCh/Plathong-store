import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { TaxRateForm } from "../tax-rate-form";

export const metadata: Metadata = { title: "Add tax rate" };

export default async function NewTaxRatePage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "tax.manage")) return <NoAccess lang={lang} />;
  return <TaxRateForm lang={lang} />;
}
