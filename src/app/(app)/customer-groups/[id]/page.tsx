import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getCustomerGroup } from "@/server/customer-groups/service";
import { CustomerGroupForm } from "../customer-group-form";

export const metadata: Metadata = { title: "Edit group" };

export default async function EditCustomerGroupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "customer_group.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const group = await getCustomerGroup(id);
  if (!group) notFound();

  // Only what the form shows is sent to the browser.
  const { updatedAt, ...formGroup } = group;
  return <CustomerGroupForm key={updatedAt} lang={lang} group={formGroup} />;
}
