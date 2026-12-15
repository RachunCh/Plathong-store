import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { formatQuantity, yen } from "@/lib/receipt";
import { hasPermission, requireUser } from "@/server/auth/session";
import { PRODUCT_ROWS_SHOWN, type ProductSort, loadProductSales, parseProductSort } from "@/server/reports/products";
import { parseRange } from "@/server/reports/range";
import { RangeForm } from "../range-form";
import { ProductPicker } from "./product-picker";

export const metadata: Metadata = { title: "Sales by product" };

const text = {
  th: {
    sort: "เรียงตาม (Sort by)",
    quantity: "จำนวนที่ขาย (Quantity sold)",
    revenue: "ยอดขาย (Sales)",
    name: "SKU",
    sku: "SKU",
    product: "สินค้า (Product)",
    free: "แจกฟรี (Free)",
    packs: "แพ็คที่ขาย (Packs sold)",
    inSets: "ขายในเซ็ต (In sets)",
    orders: "บิล (Receipts)",
    amount: "ยอดขาย (Sales)",
    total: "ยอดขายรวมทุกสินค้า (All products, tax included)",
    note: "จำนวนนับเป็นหน่วยของสินค้า (ชิ้น หรือ กก.) แพ็คนับตามจำนวนที่บรรจุ ไม่รวมบิลที่ยกเลิก ยอดขายก่อนหักส่วนลดท้ายบิล (Quantities are in the product's own unit, pieces or kg; a pack counts what it holds. Cancelled sales are left out. Sales are before any discount on the whole sale)",
    csv: "ดาวน์โหลด CSV (Download CSV)",
    empty: "ไม่มีการขายสินค้านี้ในช่วงนี้ (Nothing sold in this period)",
    cut: (n: number) => `แสดง ${n} รายการแรก ดาวน์โหลด CSV เพื่อดูทั้งหมด (Showing the first ${n}; download the CSV for all)`,
    perDay: "รายวัน (By day)",
    date: "วันที่ (Date)",
  },
  ja: {
    sort: "並び順 (Sort by)",
    quantity: "販売数量 (Quantity sold)",
    revenue: "売上 (Sales)",
    name: "SKU",
    sku: "SKU",
    product: "商品 (Product)",
    free: "無償 (Free)",
    packs: "パック販売数 (Packs sold)",
    inSets: "セット内 (In sets)",
    orders: "件数 (Receipts)",
    amount: "売上 (Sales)",
    total: "全商品の売上・税込 (All products, tax included)",
    note: "数量は商品の単位（個またはkg）で、パックは中身の数で数えます。取消した販売は含みません。売上は会計全体の値引き前です (Quantities are in the product's own unit, pieces or kg; a pack counts what it holds. Cancelled sales are left out. Sales are before any discount on the whole sale)",
    csv: "CSVダウンロード (Download CSV)",
    empty: "この期間にこの商品の販売はありません (Nothing sold in this period)",
    cut: (n: number) => `先頭の${n}件を表示しています。全件はCSVで (Showing the first ${n}; download the CSV for all)`,
    perDay: "日別 (By day)",
    date: "日付 (Date)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function SalesByProductPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "report.sales")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const { clamped, ...range } = parseRange({ from: one(params.from), to: one(params.to) });
  const sort = parseProductSort(one(params.sort));
  const productParam = z.uuid().safeParse(one(params.product));
  const productId = productParam.success ? productParam.data : null;
  const report = await loadProductSales(range, { sort, productId });
  const t = text[lang];

  const period = `from=${range.from}&to=${range.to}`;
  const keep = `${productId ? `&product=${productId}` : ""}`;
  const sortLink = (key: ProductSort) => `/reports/products?${period}&sort=${key}${keep}`;
  const extra: Record<string, string> = { sort, ...(productId ? { product: productId } : {}) };
  const selectedLabel = report.selected ? `${report.selected.sku} ${lang === "th" ? report.selected.nameTh : report.selected.nameJa}` : null;
  const maxDay = Math.max(1, ...(report.days ?? []).map((day) => day.quantity));

  return (
    <div className="space-y-5">
      <RangeForm lang={lang} basePath="/reports/products" range={range} clamped={clamped} extra={extra} />
      <ProductPicker lang={lang} period={`${period}&sort=${sort}`} selectedLabel={selectedLabel} clearHref={`/reports/products?${period}&sort=${sort}`} />

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2" data-testid="sorts">
          <span className="text-sm font-semibold text-slate-600">{t.sort}</span>
          {(["quantity", "revenue", "name"] as const).map((key) => (
            <Link key={key} href={sortLink(key)} aria-current={sort === key ? "true" : undefined} className={buttonClasses(sort === key ? "search" : "neutral")}>
              {t[key]}
            </Link>
          ))}
        </div>
        <a href={`/api/reports/products?${period}&sort=${sort}`} className={buttonClasses("success")}>{t.csv}</a>
      </div>

      <p className="text-xs text-slate-500">{t.note}</p>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[48rem] text-left text-sm" data-testid="product-sales">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">{t.product}</th>
              <th className="px-3 py-2 text-right">{t.quantity}</th>
              <th className="px-3 py-2 text-right">{t.free}</th>
              <th className="px-3 py-2 text-right">{t.packs}</th>
              <th className="px-3 py-2 text-right">{t.inSets}</th>
              <th className="px-3 py-2 text-right">{t.orders}</th>
              <th className="px-3 py-2 text-right">{t.amount}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.rows.map((row) => {
              const unit = row.byWeight ? " kg" : "";
              return (
                <tr key={row.productId} data-sku={row.sku}>
                  <td className="px-4 py-1.5">
                    <p className="font-semibold">{lang === "th" ? row.nameTh : row.nameJa}</p>
                    <p className="font-mono text-xs text-slate-500">{row.sku}</p>
                  </td>
                  <td className="px-3 py-1.5 text-right text-base font-bold tabular-nums" data-testid="quantity">{formatQuantity(row.quantity)}{unit}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{row.free > 0 ? `${formatQuantity(row.free)}${unit}` : "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{row.packs > 0 ? formatQuantity(row.packs) : "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{row.inSets > 0 ? formatQuantity(row.inSets) : "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{row.orders}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{yen(row.revenue)}</td>
                </tr>
              );
            })}
          </tbody>
          {report.rows.length > 0 ? (
            <tfoot className="border-t border-slate-300 text-sm">
              <tr>
                <td className="px-4 py-2 font-semibold" colSpan={6}>{productId ? t.amount : t.total}</td>
                <td className="px-3 py-2 text-right font-bold tabular-nums" data-testid="revenue">{yen(report.revenue)}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>
        {report.rows.length === 0 ? <p className="p-6 text-sm text-slate-500" data-testid="empty">{t.empty}</p> : null}
      </section>
      {report.truncated ? <p role="status" className="text-sm text-amber-800">{t.cut(PRODUCT_ROWS_SHOWN)}</p> : null}

      {report.days ? (
        <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <h2 className="px-4 pt-4 font-bold">{t.perDay}</h2>
          <table className="w-full min-w-[32rem] text-left text-sm" data-testid="product-days">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">{t.date}</th><th className="px-3 py-2 text-right">{t.quantity}</th><th className="px-3 py-2 text-right">{t.orders}</th><th className="px-3 py-2 text-right">{t.amount}</th><th className="w-1/4 px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.days.map((day) => (
                <tr key={day.day} data-day={day.day} className={day.quantity === 0 ? "text-slate-400" : ""}>
                  <td className="px-4 py-1.5 font-mono text-xs">{day.day}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{formatQuantity(day.quantity)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{day.orders}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{yen(day.revenue)}</td>
                  <td className="px-3 py-1.5" aria-hidden="true"><div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.round((day.quantity / maxDay) * 100)}%` }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
