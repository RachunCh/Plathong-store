import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { InfiniteRows } from "@/components/infinite-rows";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { parseCustomerFilter } from "@/server/customers/filter";
import { PAGE_SIZE, listCustomers, listGroupOptions } from "@/server/customers/service";
import { CustomerTableRow } from "./customer-row";
import { CustomerSearch } from "./customer-search";
import { loadMoreCustomers } from "./load-more";

export const metadata: Metadata = { title: "Customers" };

const text = {
  th: {
    group: "กลุ่มลูกค้า (Group)",
    allGroups: "ทั้งหมด (All)",
    status: "สถานะ (Status)",
    all: "ทั้งหมด (All)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    filter: "กรอง (Filter)",
    add: "+ เพิ่มลูกค้า (Add customer)",
    empty: "ไม่พบลูกค้า (No customers found)",
    name: "ชื่อ (Name)",
    phone: "เบอร์โทร (Phone)",
    groupCol: "กลุ่ม (Group)",
    statusCol: "สถานะ (Status)",
    loading: "กำลังโหลด… (Loading…)",
    retry: "ลองใหม่ (Retry)",
    total: (n: number) => `${n} ราย (${n} customers)`,
    created: "เพิ่มลูกค้าแล้ว (Customer added)",
    updated: "บันทึกลูกค้าแล้ว (Customer saved)",
  },
  ja: {
    group: "グループ (Group)",
    allGroups: "すべて (All)",
    status: "状態 (Status)",
    all: "すべて (All)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    filter: "絞り込み (Filter)",
    add: "+ 顧客を追加 (Add customer)",
    empty: "顧客が見つかりません (No customers found)",
    name: "名前 (Name)",
    phone: "電話番号 (Phone)",
    groupCol: "グループ (Group)",
    statusCol: "状態 (Status)",
    loading: "読み込み中… (Loading…)",
    retry: "再試行 (Retry)",
    total: (n: number) => `${n}件 (${n} customers)`,
    created: "顧客を追加しました (Customer added)",
    updated: "顧客を保存しました (Customer saved)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "customer.view")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const listParams = {
    q: one(params.q),
    group: one(params.group),
    status: one(params.status),
  };
  const filter = parseCustomerFilter(listParams);

  const t = text[lang];
  const canEdit = hasPermission(user, "customer.manage");
  const canCreate = hasPermission(user, "customer.create");
  const [{ rows, total }, groups] = await Promise.all([
    listCustomers(filter),
    listGroupOptions(),
  ]);
  const saved = one(params.saved);

  const selectClass =
    "mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-accent focus:ring-4 focus:ring-accent/15";

  return (
    <div className="space-y-5">
      {saved === "created" || saved === "updated" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {saved === "created" ? t.created : t.updated}
        </p>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="min-w-0 basis-full xl:min-w-64 xl:flex-1 xl:basis-0">
          <CustomerSearch lang={lang} defaultValue={filter.q} canEdit={canEdit} />
        </div>
        <div className="w-full sm:w-48">
          <label className="block text-sm font-semibold" htmlFor="group">{t.group}</label>
          <select id="group" name="group" defaultValue={filter.groupId ?? ""} className={selectClass}>
            <option value="">{t.allGroups}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>{group.name}</option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-40">
          <label className="block text-sm font-semibold" htmlFor="status">{t.status}</label>
          <select id="status" name="status" defaultValue={filter.status} className={selectClass}>
            <option value="all">{t.all}</option>
            <option value="active">{t.active}</option>
            <option value="inactive">{t.inactive}</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 pb-1.5">
          <button type="submit" className={buttonClasses("search")}>{t.filter}</button>
          {canCreate ? (
            <Link href="/customers/new" className={buttonClasses("success")}>{t.add}</Link>
          ) : null}
        </div>
      </form>

      <p className="text-sm text-slate-500">{t.total(total)}</p>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t.name}</th>
                <th className="px-3 py-3">{t.phone}</th>
                <th className="px-3 py-3">{t.groupCol}</th>
                <th className="px-3 py-3">{t.statusCol}</th>
                {canEdit ? <th className="px-3 py-3" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <InfiniteRows
                key={renderKey()}
                initialIds={rows.map((row) => row.id)}
                hasMore={total > PAGE_SIZE}
                loadMore={loadMoreCustomers.bind(null, listParams)}
                colSpan={canEdit ? 5 : 4}
                labels={{ loading: t.loading, retry: t.retry }}
              >
                {rows.map((row) => (
                  <CustomerTableRow key={row.id} row={row} lang={lang} canEdit={canEdit} />
                ))}
              </InfiniteRows>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
