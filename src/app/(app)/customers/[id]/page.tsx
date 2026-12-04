import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getCustomer, listGroupOptions } from "@/server/customers/service";
import { CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "Edit customer" };

export default async function EditCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "customer.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const [customer, groups] = await Promise.all([getCustomer(id), listGroupOptions()]);
  if (!customer) notFound();

  const { updatedAt, ...formCustomer } = customer;
  return (
    <CustomerForm
      key={updatedAt}
      lang={lang}
      customer={formCustomer}
      groups={groups}
    />
  );
}
