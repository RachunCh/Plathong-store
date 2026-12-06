import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listCustomerGroups } from "@/server/customer-groups/service";

export const metadata: Metadata = { title: "Customer Groups" };

const text = {
  th: {
    add: "+ เพิ่มกลุ่ม (Add group)",
    empty: "ยังไม่มีกลุ่ม (No groups yet)",
    name: "ชื่อกลุ่ม (Group)",
    customers: "ลูกค้า (Customers)",
    prices: "ราคาพิเศษ (Special prices)",
    edit: "แก้ไข (Edit)",
    created: "เพิ่มกลุ่มแล้ว (Group added)",
    updated: "บันทึกกลุ่มแล้ว (Group saved)",
    deleted: "ลบกลุ่มแล้ว (Group deleted)",
  },
  ja: {
    add: "+ グループを追加 (Add group)",
    empty: "グループはまだありません (No groups yet)",
    name: "グループ (Group)",
    customers: "顧客 (Customers)",
    prices: "特別価格 (Special prices)",
    edit: "編集 (Edit)",
    created: "グループを追加しました (Group added)",
    updated: "グループを保存しました (Group saved)",
    deleted: "グループを削除しました (Group deleted)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;

export default async function CustomerGroupsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "customer_group.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const groups = await listCustomerGroups();
  const savedParam = (await searchParams).saved;
  const saved = Array.isArray(savedParam) ? savedParam[0] : savedParam;
  const banner =
    saved === "created" ? t.created : saved === "updated" ? t.updated : saved === "deleted" ? t.deleted : null;

  return (
    <div className="space-y-5">
      {banner ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {banner}
        </p>
      ) : null}

      <div className="flex justify-end">
        <Link href="/customer-groups/new" className={buttonClasses("success")}>{t.add}</Link>
      </div>

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t.name}</th>
                <th className="px-3 py-3 text-right">{t.customers}</th>
                <th className="px-3 py-3 text-right">{t.prices}</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {groups.map((group) => (
                <tr key={group.id}>
                  <td className="px-4 py-2 font-semibold">{group.name}</td>
                  <td className="px-3 py-2 text-right">{group.customerCount}</td>
                  <td className="px-3 py-2 text-right">{group.priceCount}</td>
                  <td className="px-3 py-2 text-right">
                    <Link href={`/customer-groups/${group.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
