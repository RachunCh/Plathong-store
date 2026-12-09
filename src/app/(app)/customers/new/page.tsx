import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listGroupOptions } from "@/server/customers/service";
import { CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "Add customer" };

const noGroups = {
  th: "ต้องสร้างกลุ่มลูกค้าก่อน (Create a customer group first)",
  ja: "先に顧客グループを作成してください (Create a customer group first)",
} as const;

export default async function NewCustomerPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "customer.create")) return <NoAccess lang={lang} />;

  const groups = await listGroupOptions();
  if (groups.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6">
        <p className="font-semibold">{noGroups[lang]}</p>
        {hasPermission(user, "customer_group.manage") ? (
          <Link href="/customer-groups" className={buttonClasses("primary")}>
            {lang === "th" ? "กลุ่มลูกค้า (Customer groups)" : "顧客グループ (Customer groups)"}
          </Link>
        ) : null}
      </div>
    );
  }
  return <CustomerForm key={JSON.stringify(groups)} lang={lang} groups={groups} />;
}
