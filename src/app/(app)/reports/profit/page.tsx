import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { formatQuantity, yen } from "@/lib/receipt";
import { hasPermission, requireUser } from "@/server/auth/session";
import { loadProfitReport } from "@/server/reports/profit";
import { parseRange } from "@/server/reports/range";
import { RangeForm } from "../range-form";

export const metadata: Metadata = { title: "Profit report" };

const text = {
  th: {
    profitExcl: "กำไรก่อนภาษี (Profit before tax)",
    margin: "อัตรากำไร (Margin)",
    revenueExcl: "ยอดขายก่อนภาษี (Sales before tax)",
    costExcl: "ต้นทุนก่อนภาษี (Cost before tax)",
    inclTitle: "รวมภาษี (Tax included)",
    revenueIncl: "ยอดขาย (Sales)",
    costIncl: "ต้นทุน (Cost)",
    profitIncl: "กำไร (Profit)",
    uncovered: (lines: number, revenue: string) => `มี ${lines} รายการขาย (${revenue}) ที่สินค้าไม่มีราคาทุน ณ วันที่ขาย จึงไม่ถูกนับในรายงานนี้ ใส่ราคาทุนที่หน้าสินค้าเพื่อให้ขายครั้งต่อไปคิดกำไรได้ (${lines} sale lines, ${revenue}, had no cost price when sold, so they are not counted here. Set cost prices on the products so future sales count)`,
    charges: (amount: string) => `ค่าจัดส่ง ${amount} ไม่รวมในกำไร (Delivery charges of ${amount} are not part of the profit)`,
    basis: "คิดจากราคาทุนของสินค้า ณ วันที่ขาย ส่วนลดท้ายบิลกระจายตามสัดส่วนของแต่ละรายการ และไม่นับบิลที่ยกเลิก (Worked out from each product's cost when it was sold; a discount on the whole sale is spread over its lines; cancelled sales are left out)",
    perDay: "รายวัน (By day)",
    perProduct: "รายสินค้า (By product)",
    date: "วันที่ (Date)",
    sku: "SKU",
    name: "ชื่อ (Name)",
    quantity: "จำนวน (Quantity)",
    sales: "ยอดขาย (Sales)",
    cost: "ต้นทุน (Cost)",
    profit: "กำไร (Profit)",
    marginShort: "% กำไร (Margin)",
    noCost: "ไม่มีราคาทุน (no cost)",
    empty: "ไม่มียอดที่นับได้ในช่วงนี้ (Nothing to count in this period)",
    note: "ตัวเลขก่อนภาษีใช้ในการคิดกำไรจริง (Before-tax figures are the real profit)",
  },
  ja: {
    profitExcl: "税抜利益 (Profit before tax)",
    margin: "利益率 (Margin)",
    revenueExcl: "税抜売上 (Sales before tax)",
    costExcl: "税抜原価 (Cost before tax)",
    inclTitle: "税込 (Tax included)",
    revenueIncl: "売上 (Sales)",
    costIncl: "原価 (Cost)",
    profitIncl: "利益 (Profit)",
    uncovered: (lines: number, revenue: string) => `${lines}件の販売明細（${revenue}）は、販売時に原価が未設定だったため集計に含まれていません。今後の販売を集計するには商品に原価を設定してください (${lines} sale lines, ${revenue}, had no cost price when sold, so they are not counted here. Set cost prices on the products so future sales count)`,
    charges: (amount: string) => `配送料金 ${amount} は利益に含みません (Delivery charges of ${amount} are not part of the profit)`,
    basis: "販売時点の原価で計算します。会計全体の値引きは明細ごとに按分し、取消した販売は含みません (Worked out from each product's cost when it was sold; a discount on the whole sale is spread over its lines; cancelled sales are left out)",
    perDay: "日別 (By day)",
    perProduct: "商品別 (By product)",
    date: "日付 (Date)",
    sku: "SKU",
    name: "商品名 (Name)",
    quantity: "数量 (Quantity)",
    sales: "売上 (Sales)",
    cost: "原価 (Cost)",
    profit: "利益 (Profit)",
    marginShort: "利益率 (Margin)",
    noCost: "原価なし (no cost)",
    empty: "この期間に集計できるものはありません (Nothing to count in this period)",
    note: "税抜の数字が実際の利益です (Before-tax figures are the real profit)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
const percent = (value: number | null) => (value === null ? "—" : `${value}%`);

function Card({ label, value, testId, strong }: { label: string; value: string; testId: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className={`mt-1 tabular-nums ${strong ? "text-2xl font-bold" : "text-xl font-semibold"}`} data-testid={testId}>{value}</p>
    </div>
  );
}

export default async function ProfitReportPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  // The owner does not want anyone else to see profit: the permission AND the Owner role are both required.
  if (!hasPermission(user, "report.profit") || user.role.code !== "owner") return <NoAccess lang={lang} />;

  const params = await searchParams;
  const { clamped, ...range } = parseRange({ from: one(params.from), to: one(params.to) });
  const report = await loadProfitReport(range);
  const t = text[lang];
  const { totals } = report;
  const nothing = totals.revenueIncl === 0 && report.uncovered.lines === 0;

  return (
    <div className="space-y-5">
      <RangeForm lang={lang} basePath="/reports/profit" range={range} clamped={clamped} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card label={t.profitExcl} value={yen(totals.profitExcl)} testId="profit-excl" strong />
        <Card label={t.margin} value={percent(totals.marginPercent)} testId="margin" />
        <Card label={t.revenueExcl} value={yen(totals.revenueExcl)} testId="revenue-excl" />
        <Card label={t.costExcl} value={yen(totals.costExcl)} testId="cost-excl" />
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-xs font-semibold text-slate-500">{t.inclTitle}</p>
        <div className="mt-1 flex flex-wrap gap-x-8 gap-y-1 text-sm">
          <p>{t.revenueIncl}: <span className="font-semibold tabular-nums" data-testid="revenue-incl">{yen(totals.revenueIncl)}</span></p>
          <p>{t.costIncl}: <span className="font-semibold tabular-nums" data-testid="cost-incl">{yen(totals.costIncl)}</span></p>
          <p>{t.profitIncl}: <span className="font-semibold tabular-nums" data-testid="profit-incl">{yen(totals.profitIncl)}</span></p>
        </div>
      </div>

      {report.uncovered.lines > 0 ? (
        <p role="status" className="rounded-xl bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900" data-testid="uncovered">
          {t.uncovered(report.uncovered.lines, yen(report.uncovered.revenueIncl))}
        </p>
      ) : null}
      {report.deliveryChargesLeftOut > 0 ? <p className="text-sm text-slate-600">{t.charges(yen(report.deliveryChargesLeftOut))}</p> : null}
      <p className="text-xs text-slate-500">{t.basis}</p>

      {nothing ? <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500" data-testid="empty">{t.empty}</p> : null}

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <h2 className="px-4 pt-4 font-bold">{t.perDay}</h2>
        <p className="px-4 text-xs text-slate-500">{t.note}</p>
        <table className="w-full min-w-[34rem] text-left text-sm" data-testid="days">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">{t.date}</th><th className="px-3 py-2 text-right">{t.sales}</th><th className="px-3 py-2 text-right">{t.cost}</th><th className="px-3 py-2 text-right">{t.profit}</th><th className="px-3 py-2 text-right">{t.marginShort}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.days.map((day) => (
              <tr key={day.day} data-day={day.day} className={day.revenueExcl === 0 ? "text-slate-400" : ""}>
                <td className="px-4 py-1.5 font-mono text-xs">{day.day}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{yen(day.revenueExcl)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{yen(day.costExcl)}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(day.profitExcl)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{percent(day.marginPercent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <h2 className="px-4 pt-4 font-bold">{t.perProduct}</h2>
        <table className="w-full min-w-[40rem] text-left text-sm" data-testid="products">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">{t.sku}</th><th className="px-3 py-2">{t.name}</th><th className="px-3 py-2 text-right">{t.quantity}</th><th className="px-3 py-2 text-right">{t.sales}</th><th className="px-3 py-2 text-right">{t.cost}</th><th className="px-3 py-2 text-right">{t.profit}</th><th className="px-3 py-2 text-right">{t.marginShort}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.products.map((row) => (
              <tr key={row.sku} data-sku={row.sku}>
                <td className="px-4 py-1.5 font-mono text-xs">{row.sku}</td>
                <td className="px-3 py-1.5">
                  {lang === "th" ? row.nameTh : row.nameJa}
                  {row.linesWithoutCost > 0 ? <span className="ml-2 rounded-full bg-amber-100 px-2 text-[10px] font-semibold text-amber-800">{t.noCost}</span> : null}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatQuantity(row.quantity)}{row.byWeight ? " kg" : ""}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{yen(row.revenueExcl)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{yen(row.costExcl)}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(row.profitExcl)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{percent(row.marginPercent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
