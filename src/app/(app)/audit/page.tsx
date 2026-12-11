import type { Metadata } from "next";
import Link from "next/link";
import { InfiniteRows } from "@/components/infinite-rows";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { renderKey } from "@/lib/render-key";
import { type AuditListParams, parseAuditFilter } from "@/server/audit-view/filter";
import { listActorOptions, listAuditLog } from "@/server/audit-view/service";
import { hasPermission, requireUser } from "@/server/auth/session";
import { AuditTableRow } from "./audit-row";
import { loadMoreAudit } from "./load-more";

export const metadata: Metadata = { title: "Audit Log" };

const text = {
  th: {
    search: "ค้นหา (Search)",
    searchHint: "SKU, อีเมล, ชื่อ… (SKU, email, name…)",
    area: "หมวด (Area)",
    allAreas: "ทั้งหมด (All)",
    actor: "ผู้ทำรายการ (Who)",
    everyone: "ทุกคน (Everyone)",
    nobody: "ไม่ได้ลงชื่อเข้าใช้ (Not signed in)",
    from: "ตั้งแต่วันที่ (From)",
    to: "ถึงวันที่ (To)",
    filter: "กรอง (Filter)",
    reset: "ล้าง (Clear)",
    empty: "ไม่พบรายการ (No entries found)",
    when: "เวลา (When)",
    who: "ใคร (Who)",
    what: "ทำอะไร (What)",
    details: "รายละเอียด (Details)",
    loading: "กำลังโหลด… (Loading…)",
    retry: "ลองใหม่ (Retry)",
    areas: {
      auth: "เข้าสู่ระบบ/รหัสผ่าน (Sign-in & passwords)",
      product: "สินค้า (Products)",
      inventory: "สต็อก (Stock)",
      sale: "การขาย (Sales)",
      settings: "ข้อมูลร้าน (Store details)",
      customer: "ลูกค้า (Customers)",
      customer_group: "กลุ่มลูกค้า (Customer groups)",
      category: "หมวดหมู่ (Categories)",
      tax_rate: "อัตราภาษี (Tax rates)",
      user: "ผู้ใช้ (Users)",
      role: "บทบาทและสิทธิ์ (Roles)",
    },
  },
  ja: {
    search: "検索 (Search)",
    searchHint: "SKU、メール、名前… (SKU, email, name…)",
    area: "分類 (Area)",
    allAreas: "すべて (All)",
    actor: "操作者 (Who)",
    everyone: "全員 (Everyone)",
    nobody: "ログインなし (Not signed in)",
    from: "開始日 (From)",
    to: "終了日 (To)",
    filter: "絞り込み (Filter)",
    reset: "クリア (Clear)",
    empty: "記録がありません (No entries found)",
    when: "日時 (When)",
    who: "誰が (Who)",
    what: "操作 (What)",
    details: "詳細 (Details)",
    loading: "読み込み中… (Loading…)",
    retry: "再試行 (Retry)",
    areas: {
      auth: "ログイン・パスワード (Sign-in & passwords)",
      product: "商品 (Products)",
      inventory: "在庫 (Stock)",
      sale: "販売 (Sales)",
      settings: "店舗情報 (Store details)",
      customer: "顧客 (Customers)",
      customer_group: "顧客グループ (Customer groups)",
      category: "カテゴリ (Categories)",
      tax_rate: "税率 (Tax rates)",
      user: "ユーザー (Users)",
      role: "ロールと権限 (Roles)",
    },
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function AuditPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "audit.view")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const listParams: AuditListParams = {
    q: one(params.q),
    area: one(params.area),
    actor: one(params.actor),
    from: one(params.from),
    to: one(params.to),
  };
  const filter = parseAuditFilter(listParams);
  const t = text[lang];
  const canViewCost = hasPermission(user, "product.cost.view");
  const [{ rows, hasMore }, actors] = await Promise.all([listAuditLog(filter), listActorOptions()]);

  const field =
    "mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-accent focus:ring-4 focus:ring-accent/15";

  return (
    <div className="space-y-5">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="w-full sm:w-64">
          <label className="block text-sm font-semibold" htmlFor="q">{t.search}</label>
          <input id="q" name="q" type="search" defaultValue={filter.q} maxLength={100} autoComplete="off" placeholder={t.searchHint} className={field} />
        </div>
        <div className="w-full sm:w-52">
          <label className="block text-sm font-semibold" htmlFor="area">{t.area}</label>
          <select id="area" name="area" defaultValue={filter.area ?? ""} className={field}>
            <option value="">{t.allAreas}</option>
            {Object.entries(t.areas).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-48">
          <label className="block text-sm font-semibold" htmlFor="actor">{t.actor}</label>
          <select id="actor" name="actor" defaultValue={filter.actor ?? ""} className={field}>
            <option value="">{t.everyone}</option>
            <option value="none">{t.nobody}</option>
            {actors.map((actor) => (
              <option key={actor.id} value={actor.id}>{actor.name}</option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-40">
          <label className="block text-sm font-semibold" htmlFor="from">{t.from}</label>
          <input id="from" name="from" type="date" defaultValue={filter.from ?? ""} className={field} />
        </div>
        <div className="w-full sm:w-40">
          <label className="block text-sm font-semibold" htmlFor="to">{t.to}</label>
          <input id="to" name="to" type="date" defaultValue={filter.to ?? ""} className={field} />
        </div>
        <div className="flex flex-wrap gap-2 pb-1.5">
          <button type="submit" className={buttonClasses("search")}>{t.filter}</button>
          <Link href="/audit" className={buttonClasses("neutral")}>{t.reset}</Link>
        </div>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t.when}</th>
                <th className="px-3 py-3">{t.who}</th>
                <th className="px-3 py-3">{t.what}</th>
                <th className="px-3 py-3">{t.details}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <InfiniteRows
                key={renderKey()}
                initialIds={rows.map((row) => row.id)}
                hasMore={hasMore}
                loadMore={loadMoreAudit.bind(null, listParams)}
                colSpan={4}
                labels={{ loading: t.loading, retry: t.retry }}
              >
                {rows.map((row) => (
                  <AuditTableRow key={row.id} row={row} lang={lang} canViewCost={canViewCost} />
                ))}
              </InfiniteRows>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
