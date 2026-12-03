import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listCustomerGroups } from "@/server/customer-groups/service";
import {
  CustomerGroupForm,
  DeleteGroupForm,
} from "./customer-group-form";

export const metadata: Metadata = { title: "Customer Groups" };

const text = {
  th: {
    title: "กลุ่มลูกค้า",
    description:
      "สร้างกลุ่มลูกค้าได้ตามต้องการ แต่ละกลุ่มมีสิทธิพิเศษเพียงอย่างเดียวคือราคาพิเศษที่ตั้งไว้ในแต่ละสินค้า ลูกค้าหนึ่งคนอยู่ได้หนึ่งกลุ่ม ส่วนลูกค้าทั่วไป (ไม่มีโปรไฟล์) ใช้ราคามาตรฐาน",
    add: "เพิ่มกลุ่มใหม่ (Add a group)",
    existing: "กลุ่มทั้งหมด (All groups)",
    empty: "ยังไม่มีกลุ่ม (No groups yet)",
    counts: (customers: number, prices: number) =>
      `ลูกค้า ${customers} คน · ราคาพิเศษ ${prices} รายการ (${customers} customers · ${prices} special prices)`,
  },
  ja: {
    title: "顧客グループ",
    description:
      "顧客グループは自由に作成できます。グループの特典は、商品ごとに設定する特別価格のみです。顧客は1つのグループに所属し、顧客登録のないゲストは標準価格になります。",
    add: "グループを追加 (Add a group)",
    existing: "すべてのグループ (All groups)",
    empty: "グループはまだありません (No groups yet)",
    counts: (customers: number, prices: number) =>
      `顧客 ${customers}人 · 特別価格 ${prices}件 (${customers} customers · ${prices} special prices)`,
  },
} as const;

const descriptionEn =
  "Create groups as you need. A group's only privilege is the special price set on each product. A customer belongs to one group; guests without a profile pay the standard price.";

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
      <PageHeader
        title={t.title}
        titleEn="Customer Groups"
        description={`${t.description} ${descriptionEn}`}
      />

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
