import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getTaxRate } from "@/server/tax-rates/service";
import { TaxRateForm } from "../tax-rate-form";

export const metadata: Metadata = { title: "Edit tax rate" };

export default async function EditTaxRatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "tax.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const rate = await getTaxRate(id);
  if (!rate) notFound();

  // Only what the form shows is sent to the browser.
  const { updatedAt, ...formRate } = rate;
  return <TaxRateForm key={updatedAt} lang={lang} rate={formRate} />;
}
