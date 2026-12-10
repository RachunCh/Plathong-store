import type { Metadata } from "next";
import { InfiniteRows } from "@/components/infinite-rows";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { PAGE_SIZE, listSales } from "@/server/sales/list";
import { parseSaleFilter } from "@/server/sales/list-filter";
import { loadMoreSales } from "./load-more";
import { SaleSearch } from "./sale-search";
import { SaleTableRow } from "./sale-row";

export const metadata: Metadata = { title: "Sales" };

const text = {
  th: {
    from: "ตั้งแต่วันที่ (From)",
    to: "ถึงวันที่ (To)",
    payment: "ชำระโดย (Payment)",
    kind: "การรับสินค้า (Fulfilment)",
    status: "สถานะ (Status)",
    all: "ทั้งหมด (All)",
    cash: "เงินสด (Cash)",
    bank_transfer: "โอนเงิน (Bank transfer)",
    cod: "เก็บเงินปลายทาง (COD)",
    pickup: "รับที่ร้าน (Pickup)",
    delivery: "จัดส่งทั้งหมด (All deliveries)",
    preparing: "เตรียมจัดส่ง (Preparing)",
    shipped: "ส่งแล้ว (Shipped)",
    delivered: "ถึงผู้รับแล้ว (Delivered)",
    completed: "สำเร็จ (Completed)",
    cancelled: "ยกเลิก (Cancelled)",
    filter: "กรอง (Filter)",
    empty: "ไม่พบรายการขาย (No sales found)",
    receipt: "เลขที่ใบเสร็จ (Receipt no.)",
    date: "วันที่ (Date)",
    customer: "ลูกค้า (Customer)",
    total: "ยอดรวม (Total)",
    paymentCol: "ชำระโดย (Payment)",
    delivery_col: "การจัดส่ง (Delivery)",
    loading: "กำลังโหลด… (Loading…)",
    retry: "ลองใหม่ (Retry)",
    count: (n: number) => `${n} รายการ (${n} sales)`,
    saved: "บันทึกข้อมูลการจัดส่งแล้ว (Shipping saved)",
    cancelledBanner: "ยกเลิกรายการขายแล้ว คืนสินค้าเข้าสต็อกเรียบร้อย (Sale cancelled; the stock was put back)",
  },
  ja: {
    from: "開始日 (From)",
    to: "終了日 (To)",
    payment: "支払方法 (Payment)",
    kind: "受取方法 (Fulfilment)",
    status: "状態 (Status)",
    all: "すべて (All)",
    cash: "現金 (Cash)",
    bank_transfer: "銀行振込 (Bank transfer)",
    cod: "代引き (COD)",
    pickup: "店頭受取 (Pickup)",
    delivery: "配送すべて (All deliveries)",
    preparing: "発送準備中 (Preparing)",
    shipped: "発送済み (Shipped)",
    delivered: "配達完了 (Delivered)",
    completed: "完了 (Completed)",
    cancelled: "取消済み (Cancelled)",
    filter: "絞り込み (Filter)",
    empty: "販売が見つかりません (No sales found)",
    receipt: "レシート番号 (Receipt no.)",
    date: "日時 (Date)",
    customer: "顧客 (Customer)",
    total: "合計 (Total)",
    paymentCol: "支払方法 (Payment)",
    delivery_col: "配送 (Delivery)",
    loading: "読み込み中… (Loading…)",
    retry: "再試行 (Retry)",
    count: (n: number) => `${n}件 (${n} sales)`,
    saved: "配送情報を保存しました (Shipping saved)",
    cancelledBanner: "販売を取り消し、在庫に戻しました (Sale cancelled; the stock was put back)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function SalesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "sale.view")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const listParams = {
    q: one(params.q),
    from: one(params.from),
    to: one(params.to),
    payment: one(params.payment),
    kind: one(params.kind),
    status: one(params.status),
  };
  const filter = parseSaleFilter(listParams);
  const t = text[lang];
  const canShip = hasPermission(user, "sale.create");
  const { rows, total } = await listSales(filter);

  const field =
    "mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-accent focus:ring-4 focus:ring-accent/15";

  return (
    <div className="space-y-5">
      {one(params.saved) === "shipping" || one(params.saved) === "cancelled" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {one(params.saved) === "cancelled" ? t.cancelledBanner : t.saved}
        </p>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="min-w-0 basis-full">
          <SaleSearch lang={lang} defaultValue={filter.q} />
        </div>
        <div className="w-full sm:w-40">
          <label className="block text-sm font-semibold" htmlFor="from">{t.from}</label>
          <input id="from" name="from" type="date" defaultValue={filter.from ?? ""} className={field} />
        </div>
        <div className="w-full sm:w-40">
          <label className="block text-sm font-semibold" htmlFor="to">{t.to}</label>
          <input id="to" name="to" type="date" defaultValue={filter.to ?? ""} className={field} />
        </div>
        <div className="w-full sm:w-44">
          <label className="block text-sm font-semibold" htmlFor="payment">{t.payment}</label>
          <select id="payment" name="payment" defaultValue={filter.payment ?? ""} className={field}>
            <option value="">{t.all}</option>
            {(["cash", "bank_transfer", "cod"] as const).map((value) => (
              <option key={value} value={value}>{t[value]}</option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-52">
          <label className="block text-sm font-semibold" htmlFor="kind">{t.kind}</label>
          <select id="kind" name="kind" defaultValue={filter.kind ?? ""} className={field}>
            <option value="">{t.all}</option>
            {(["pickup", "delivery", "preparing", "shipped", "delivered"] as const).map((value) => (
              <option key={value} value={value}>{t[value]}</option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-40">
          <label className="block text-sm font-semibold" htmlFor="status">{t.status}</label>
          <select id="status" name="status" defaultValue={filter.status ?? ""} className={field}>
            <option value="">{t.all}</option>
            <option value="completed">{t.completed}</option>
            <option value="cancelled">{t.cancelled}</option>
          </select>
        </div>
        <div className="pb-1.5">
          <button type="submit" className={buttonClasses("search")}>{t.filter}</button>
        </div>
      </form>

      <p className="text-sm text-slate-500">{t.count(total)}</p>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t.receipt}</th>
                <th className="px-3 py-3">{t.date}</th>
                <th className="px-3 py-3">{t.customer}</th>
                <th className="px-3 py-3 text-right">{t.total}</th>
                <th className="px-3 py-3">{t.paymentCol}</th>
                <th className="px-3 py-3">{t.delivery_col}</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <InfiniteRows
                key={renderKey()}
                initialIds={rows.map((row) => row.id)}
                hasMore={total > PAGE_SIZE}
                loadMore={loadMoreSales.bind(null, listParams)}
                colSpan={7}
                labels={{ loading: t.loading, retry: t.retry }}
              >
                {rows.map((row) => (
                  <SaleTableRow key={row.id} row={row} lang={lang} canShip={canShip} />
                ))}
              </InfiniteRows>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
