import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { formatTokyoDateTime, yen } from "@/lib/receipt";
import { CARRIER_NAMES } from "@/server/sales/delivery";
import type { SaleRow as Row } from "@/server/sales/list";

const text = {
  th: {
    open: "เปิด (Open)",
    shipping: "จัดส่ง (Shipping)",
    cash: "เงินสด (Cash)",
    bank_transfer: "โอนเงิน (Bank transfer)",
    cod: "เก็บเงินปลายทาง (COD)",
    pickup: "รับที่ร้าน (Pickup)",
    preparing: "เตรียมจัดส่ง (Preparing)",
    shipped: "ส่งแล้ว (Shipped)",
    delivered: "ถึงผู้รับแล้ว (Delivered)",
    cancelled: "ยกเลิก (Cancelled)",
    walkIn: "ลูกค้าทั่วไป (Walk-in)",
  },
  ja: {
    open: "開く (Open)",
    shipping: "配送 (Shipping)",
    cash: "現金 (Cash)",
    bank_transfer: "銀行振込 (Bank transfer)",
    cod: "代引き (COD)",
    pickup: "店頭受取 (Pickup)",
    preparing: "発送準備中 (Preparing)",
    shipped: "発送済み (Shipped)",
    delivered: "配達完了 (Delivered)",
    cancelled: "取消済み (Cancelled)",
    walkIn: "一般のお客様 (Walk-in)",
  },
} as const;

const badge = "inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset";
const tone = {
  slate: "bg-slate-100 text-slate-600 ring-slate-200",
  amber: "bg-amber-50 text-amber-700 ring-amber-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  red: "bg-red-50 text-red-700 ring-red-200",
} as const;

export function SaleTableRow({ row, lang, canShip }: { row: Row; lang: Lang; canShip: boolean }) {
  const t = text[lang];
  const cancelled = row.status === "cancelled";

  let where: { label: string; tone: keyof typeof tone };
  if (cancelled) where = { label: t.cancelled, tone: "red" };
  else if (row.deliveryStatus) {
    where = {
      label: t[row.deliveryStatus],
      tone: row.deliveryStatus === "preparing" ? "amber" : row.deliveryStatus === "shipped" ? "blue" : "green",
    };
  } else where = { label: t.pickup, tone: "slate" };

  return (
    <tr className={cancelled ? "bg-slate-50 text-slate-400" : ""} data-testid="sale-row" data-receipt={row.receiptNumber}>
      <td className="whitespace-nowrap px-4 py-2 font-mono font-semibold">{row.receiptNumber}</td>
      <td className="whitespace-nowrap px-3 py-2">{formatTokyoDateTime(row.createdAt)}</td>
      <td className="px-3 py-2">{row.name ?? t.walkIn}</td>
      <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${cancelled ? "line-through" : ""}`}>{yen(row.total)}</td>
      <td className="whitespace-nowrap px-3 py-2">{t[row.paymentMethod]}</td>
      <td className="px-3 py-2">
        <span className={`${badge} ${tone[where.tone]}`}>{where.label}</span>
        {row.carrier && row.trackingNumber ? (
          <p className="mt-1 text-xs text-slate-500">
            {CARRIER_NAMES[row.carrier].ja} <span className="font-mono">{row.trackingNumber}</span>
          </p>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right">
        <div className="flex justify-end gap-2">
          {canShip && row.fulfillment === "delivery" && !cancelled ? (
            <Link href={`/sales/${row.id}/shipping`} className={buttonClasses("search")}>{t.shipping}</Link>
          ) : null}
          <Link href={`/sales/${row.id}`} className={buttonClasses("primary")}>{t.open}</Link>
        </div>
      </td>
    </tr>
  );
}
