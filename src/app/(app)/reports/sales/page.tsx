import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import { formatQuantity, yen } from "@/lib/receipt";
import { hasPermission, requireUser } from "@/server/auth/session";
import { parseRange } from "@/server/reports/range";
import { loadSalesReport } from "@/server/reports/sales";
import { RangeForm } from "../range-form";

export const metadata: Metadata = { title: "Sales report" };

const text = {
  th: {
    sales: "จำนวนบิล (Sales)",
    total: "ยอดขายรวม รวมภาษี (Total, tax included)",
    beforeTax: "ยอดก่อนภาษี (Before tax)",
    tax: "ภาษี (Tax)",
    average: "เฉลี่ยต่อบิล (Average sale)",
    discount: "ส่วนลดรวม (Discounts)",
    charges: "ค่าจัดส่งที่เก็บ รวมในยอดขาย (Delivery charges, included)",
    cancelled: (n: number, total: string) => `ยกเลิก ${n} บิล ${total} ไม่รวมในตัวเลขด้านบน (${n} cancelled sales, ${total}, not included above)`,
    csv: "ดาวน์โหลด CSV (Download CSV)",
    perDay: "รายวัน (By day)",
    date: "วันที่ (Date)",
    count: "บิล (Sales)",
    amount: "ยอด (Total)",
    byPayment: "แยกตามวิธีชำระ (By payment)",
    byKind: "แยกตามการรับสินค้า (Pickup / delivery)",
    byTax: "แยกตามอัตราภาษี (By tax rate)",
    rate: "อัตรา (Rate)",
    taxable: "ยอดรวมภาษี (Tax included)",
    before: "ก่อนภาษี (Before tax)",
    taxAmount: "ภาษี (Tax)",
    top: "สินค้าขายดี (Top products)",
    sku: "SKU",
    name: "ชื่อ (Name)",
    quantity: "จำนวน (Quantity)",
    revenue: "ยอดขาย (Sales)",
    allProducts: "ดูทุกสินค้า (All products)",
    topNote: "ยอดขายต่อสินค้า ก่อนหักส่วนลดท้ายบิล (Per product, before any discount on the whole sale)",
    cash: "เงินสด (Cash)",
    bank_transfer: "โอนเงิน (Bank transfer)",
    cod: "เก็บเงินปลายทาง (COD)",
    pickup: "รับที่ร้าน (Pickup)",
    delivery: "จัดส่ง (Delivery)",
    empty: "ไม่มีการขายในช่วงนี้ (No sales in this period)",
    none: "—",
  },
  ja: {
    sales: "販売件数 (Sales)",
    total: "売上合計・税込 (Total, tax included)",
    beforeTax: "税抜売上 (Before tax)",
    tax: "消費税 (Tax)",
    average: "1件あたり (Average sale)",
    discount: "値引き合計 (Discounts)",
    charges: "配送料金（売上に含む） (Delivery charges, included)",
    cancelled: (n: number, total: string) => `取消 ${n}件 ${total}（上記には含みません） (${n} cancelled sales, ${total}, not included above)`,
    csv: "CSVダウンロード (Download CSV)",
    perDay: "日別 (By day)",
    date: "日付 (Date)",
    count: "件数 (Sales)",
    amount: "金額 (Total)",
    byPayment: "支払方法別 (By payment)",
    byKind: "受取方法別 (Pickup / delivery)",
    byTax: "税率別 (By tax rate)",
    rate: "税率 (Rate)",
    taxable: "税込金額 (Tax included)",
    before: "税抜金額 (Before tax)",
    taxAmount: "消費税 (Tax)",
    top: "売れ筋商品 (Top products)",
    sku: "SKU",
    name: "商品名 (Name)",
    quantity: "数量 (Quantity)",
    revenue: "売上 (Sales)",
    allProducts: "すべての商品 (All products)",
    topNote: "商品別。会計全体の値引き前 (Per product, before any discount on the whole sale)",
    cash: "現金 (Cash)",
    bank_transfer: "銀行振込 (Bank transfer)",
    cod: "代引き (COD)",
    pickup: "店頭受取 (Pickup)",
    delivery: "配送 (Delivery)",
    empty: "この期間の販売はありません (No sales in this period)",
    none: "—",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

function Card({ label, value, testId, strong }: { label: string; value: string; testId: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className={`mt-1 tabular-nums ${strong ? "text-2xl font-bold" : "text-xl font-semibold"}`} data-testid={testId}>{value}</p>
    </div>
  );
}

export default async function SalesReportPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "report.sales")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const { clamped, ...range } = parseRange({ from: one(params.from), to: one(params.to) });
  const report = await loadSalesReport(range);
  const t = text[lang];
  const { summary } = report;
  const maxDay = Math.max(1, ...report.days.map((day) => day.total));

  return (
    <div className="space-y-5">
      <RangeForm lang={lang} basePath="/reports/sales" range={range} clamped={clamped} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card label={t.total} value={yen(summary.total)} testId="total" strong />
        <Card label={t.sales} value={String(summary.sales)} testId="count" />
        <Card label={t.beforeTax} value={yen(summary.beforeTax)} testId="before-tax" />
        <Card label={t.tax} value={yen(summary.tax)} testId="tax" />
        <Card label={t.average} value={yen(summary.average)} testId="average" />
        <Card label={t.discount} value={yen(summary.discount)} testId="discount" />
        <Card label={t.charges} value={yen(summary.deliveryCharges)} testId="charges" />
      </div>
      {summary.cancelled > 0 ? (
        <p className="text-sm text-slate-600" data-testid="cancelled-note">{t.cancelled(summary.cancelled, yen(summary.cancelledTotal))}</p>
      ) : null}

      <div className="flex justify-end print:hidden">
        <a href={`/api/reports/sales?from=${range.from}&to=${range.to}`} className={buttonClasses("success")}>{t.csv}</a>
      </div>

      {summary.sales === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500" data-testid="empty">{t.empty}</p>
      ) : null}

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <h2 className="px-4 pt-4 font-bold">{t.perDay}</h2>
        <table className="w-full min-w-[32rem] text-left text-sm" data-testid="days">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">{t.date}</th><th className="px-3 py-2 text-right">{t.count}</th><th className="px-3 py-2 text-right">{t.amount}</th><th className="w-1/3 px-3 py-2" /></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.days.map((day) => (
              <tr key={day.day} data-day={day.day} className={day.sales === 0 ? "text-slate-400" : ""}>
                <td className="px-4 py-1.5 font-mono text-xs">{day.day}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{day.sales}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(day.total)}</td>
                <td className="px-3 py-1.5" aria-hidden="true">
                  <div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.round((day.total / maxDay) * 100)}%` }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <h2 className="px-4 pt-4 font-bold">{t.byPayment}</h2>
          <table className="w-full text-left text-sm" data-testid="payments">
            <tbody className="divide-y divide-slate-100">
              {report.payments.map((row) => (
                <tr key={row.method} data-method={row.method}>
                  <td className="px-4 py-1.5">{t[row.method as "cash" | "bank_transfer" | "cod"]}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{row.sales}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <h2 className="px-4 pt-4 font-bold">{t.byKind}</h2>
          <table className="w-full text-left text-sm" data-testid="kinds">
            <tbody className="divide-y divide-slate-100">
              {report.fulfillments.map((row) => (
                <tr key={row.kind} data-kind={row.kind}>
                  <td className="px-4 py-1.5">{t[row.kind as "pickup" | "delivery"]}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{row.sales}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <h2 className="px-4 pt-4 font-bold">{t.byTax}</h2>
        <table className="w-full min-w-[28rem] text-left text-sm" data-testid="tax-rates">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">{t.rate}</th><th className="px-3 py-2 text-right">{t.taxable}</th><th className="px-3 py-2 text-right">{t.before}</th><th className="px-3 py-2 text-right">{t.taxAmount}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.taxRates.map((row) => (
              <tr key={row.rate} data-rate={row.rate}>
                <td className="px-4 py-1.5 font-semibold">{row.rate}%</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{yen(row.taxableIncl)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{yen(row.beforeTax)}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(row.tax)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 px-4 pt-4">
          <h2 className="font-bold">{t.top}</h2>
          <Link href={`/reports/products?from=${range.from}&to=${range.to}`} className={`${buttonClasses("search")} print:hidden`}>{t.allProducts}</Link>
        </div>
        <p className="px-4 text-xs text-slate-500">{t.topNote}</p>
        <table className="w-full min-w-[32rem] text-left text-sm" data-testid="products">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">{t.sku}</th><th className="px-3 py-2">{t.name}</th><th className="px-3 py-2 text-right">{t.quantity}</th><th className="px-3 py-2 text-right">{t.revenue}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.products.map((row) => (
              <tr key={row.sku} data-sku={row.sku}>
                <td className="px-4 py-1.5 font-mono text-xs">{row.sku}</td>
                <td className="px-3 py-1.5">{lang === "th" ? row.nameTh : row.nameJa}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatQuantity(row.quantity)}{row.byWeight ? " kg" : ""}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(row.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
