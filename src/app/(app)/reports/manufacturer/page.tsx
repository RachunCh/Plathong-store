import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { formatQuantity, formatTokyoDateTime } from "@/lib/receipt";
import { hasPermission, requireUser } from "@/server/auth/session";
import { loadManufacturerReport } from "@/server/reports/manufacturer";
import { parseRange } from "@/server/reports/range";
import { RangeForm } from "../range-form";

export const metadata: Metadata = { title: "For the manufacturer" };

const text = {
  th: {
    orders: "จำนวนออเดอร์ (Orders)",
    products: "จำนวนสินค้าที่ต่างกัน (Different products)",
    csv: "ดาวน์โหลด CSV (Download CSV)",
    byProduct: "จำนวนของแต่ละสินค้า (Quantity of each product)",
    sku: "SKU",
    name: "สินค้า (Product)",
    quantity: "จำนวน (Quantity)",
    ordersCol: "ออเดอร์ (Orders)",
    byOrder: "รายการออเดอร์ (Orders)",
    date: "วันที่ (Date)",
    receipt: "เลขที่ใบเสร็จ (Receipt)",
    items: "สินค้า (Items)",
    note: "หมายเหตุ (Note)",
    open: "เปิด (Open)",
    note1: "นับเฉพาะสินค้าที่กดฟรีในออเดอร์ที่เลือกเหตุผล \"เพื่อนำไปผลิต\" ไม่รวมบิลที่ยกเลิก จำนวนนับเป็นหน่วยของสินค้า (ชิ้น หรือ กก.) แพ็คนับตามจำนวนที่บรรจุ (Only the lines marked free in orders with the reason \"for the manufacturer\"; cancelled sales are left out; quantities are in the product's own unit, pieces or kg, and a pack counts what it holds)",
    empty: "ไม่มีรายการในช่วงนี้ (Nothing was given for the manufacturer in this period)",
  },
  ja: {
    orders: "注文数 (Orders)",
    products: "商品の種類 (Different products)",
    csv: "CSVダウンロード (Download CSV)",
    byProduct: "商品ごとの数量 (Quantity of each product)",
    sku: "SKU",
    name: "商品名 (Product)",
    quantity: "数量 (Quantity)",
    ordersCol: "注文数 (Orders)",
    byOrder: "注文一覧 (Orders)",
    date: "日付 (Date)",
    receipt: "レシート番号 (Receipt)",
    items: "商品 (Items)",
    note: "メモ (Note)",
    open: "開く (Open)",
    note1: "理由が「メーカー提供」の注文のうち、無償にした明細だけを数えます。取消した販売は含みません。数量は商品の単位（個またはkg）で、パックは中身の数で数えます (Only the lines marked free in orders with the reason \"for the manufacturer\"; cancelled sales are left out; quantities are in the product's own unit, pieces or kg, and a pack counts what it holds)",
    empty: "この期間にメーカー提供はありません (Nothing was given for the manufacturer in this period)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function ManufacturerReportPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "report.sales")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const { clamped, ...range } = parseRange({ from: one(params.from), to: one(params.to) });
  const report = await loadManufacturerReport(range);
  const t = text[lang];
  const name = (row: { nameTh: string; nameJa: string }) => (lang === "th" ? row.nameTh : row.nameJa);
  const unit = (byWeight: boolean) => (byWeight ? " kg" : "");

  return (
    <div className="space-y-5">
      <RangeForm lang={lang} basePath="/reports/manufacturer" range={range} clamped={clamped} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold">{t.orders}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums" data-testid="order-count">{report.orderCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold">{t.products}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums" data-testid="product-count">{report.productCount}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-xs">{t.note1}</p>
        <a href={`/api/reports/manufacturer?from=${range.from}&to=${range.to}`} className={`${buttonClasses("success")} print:hidden`}>{t.csv}</a>
      </div>

      {report.orderCount === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm" data-testid="empty">{t.empty}</p>
      ) : (
        <>
          <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <h2 className="px-4 pt-4 font-bold">{t.byProduct}</h2>
            <table className="w-full min-w-[28rem] text-left text-sm" data-testid="manufacturer-products">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide">
                <tr><th className="px-4 py-2">{t.name}</th><th className="px-3 py-2 text-right">{t.quantity}</th><th className="px-3 py-2 text-right">{t.ordersCol}</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.products.map((row) => (
                  <tr key={row.productId} data-sku={row.sku}>
                    <td className="px-4 py-1.5">
                      <p className="font-semibold">{name(row)}</p>
                      <p className="font-mono text-xs">{row.sku}</p>
                    </td>
                    <td className="px-3 py-1.5 text-right text-base font-bold tabular-nums" data-testid="quantity">{formatQuantity(row.quantity)}{unit(row.byWeight)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{row.orders}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <h2 className="px-4 pt-4 font-bold">{t.byOrder}</h2>
            <table className="w-full min-w-[40rem] text-left text-sm" data-testid="manufacturer-orders">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide">
                <tr><th className="px-4 py-2">{t.date}</th><th className="px-3 py-2">{t.receipt}</th><th className="px-3 py-2">{t.items}</th><th className="px-3 py-2">{t.note}</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.orders.map((order) => (
                  <tr key={order.saleId} data-receipt={order.receiptNumber}>
                    <td className="px-4 py-1.5 whitespace-nowrap text-xs">{formatTokyoDateTime(order.at)}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{order.receiptNumber}</td>
                    <td className="px-3 py-1.5 text-xs">
                      {order.items.map((item) => `${name(item)} × ${formatQuantity(item.quantity)}${unit(item.byWeight)}`).join("、")}
                    </td>
                    <td className="px-3 py-1.5 text-xs">{order.note ?? "—"}</td>
                    <td className="px-3 py-1.5 text-right print:hidden">
                      <Link href={`/sales/${order.saleId}`} className={buttonClasses("search")}>{t.open}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
