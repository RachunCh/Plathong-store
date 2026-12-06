import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { CustomerGroupForm } from "../customer-group-form";

export const metadata: Metadata = { title: "Add group" };

export default async function NewCustomerGroupPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "customer_group.manage")) return <NoAccess lang={lang} />;
  return <CustomerGroupForm lang={lang} />;
}
