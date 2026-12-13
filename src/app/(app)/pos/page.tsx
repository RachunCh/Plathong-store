import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { Register } from "./register";

export const metadata: Metadata = { title: "POS" };

export default async function PosPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "sale.create")) return <NoAccess lang={lang} />;
  return <Register lang={lang} canPickCustomer={hasPermission(user, "customer.view")} canCancel={hasPermission(user, "sale.cancel")} canGiveFree={hasPermission(user, "sale.free")} />;
}
