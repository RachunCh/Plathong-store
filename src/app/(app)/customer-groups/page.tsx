import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listCustomerGroups } from "@/server/customer-groups/service";
import {
  CustomerGroupForm,
  DeleteGroupForm,
} from "./customer-group-form";

export const metadata: Metadata = { title: "Customer Groups" };

const text = {
  th: {
    add: "เพิ่มกลุ่มใหม่ (Add a group)",
    existing: "กลุ่มทั้งหมด (All groups)",
    empty: "ยังไม่มีกลุ่ม (No groups yet)",
    counts: (customers: number, prices: number) =>
      `ลูกค้า ${customers} คน · ราคาพิเศษ ${prices} รายการ (${customers} customers · ${prices} special prices)`,
  },
  ja: {
    add: "グループを追加 (Add a group)",
    existing: "すべてのグループ (All groups)",
    empty: "グループはまだありません (No groups yet)",
    counts: (customers: number, prices: number) =>
      `顧客 ${customers}人 · 特別価格 ${prices}件 (${customers} customers · ${prices} special prices)`,
  },
} as const;

export default async function CustomerGroupsPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "customer_group.manage")) {
    return <NoAccess lang={lang} />;
  }

  const t = text[lang];
  const groups = await listCustomerGroups();

  return (
    <>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 font-bold">{t.add}</h2>
        <CustomerGroupForm lang={lang} />
      </section>

      <section className="mt-8">
        <h2 className="mb-3 font-bold">{t.existing}</h2>
        {groups.length === 0 ? (
          <p className="text-sm text-slate-500">{t.empty}</p>
        ) : (
          <ul className="space-y-3">
            {groups.map((group) => (
              <li
                key={`${group.id}-${group.name}-${group.customerCount}-${group.priceCount}`}
                className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5"
              >
                <div className="min-w-72 flex-1">
                  <CustomerGroupForm lang={lang} group={group} />
                  <p className="mt-2 text-xs text-slate-500">
                    {t.counts(group.customerCount, group.priceCount)}
                  </p>
                </div>
                <DeleteGroupForm lang={lang} group={group} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
