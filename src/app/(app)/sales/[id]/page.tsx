import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { hasPermission, requireUser } from "@/server/auth/session";
import { formatTokyoDateTime } from "@/lib/receipt";
import { getReceipt } from "@/server/sales/receipt";
import { DeliveryNoteView, ReceiptView } from "./documents";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Receipt" };

const text = {
  th: {
    print: "พิมพ์ (Print)",
    receipt: "ใบเสร็จ (Receipt)",
    note: "ใบส่งของ A4 (Delivery note)",
    register: "กลับหน้าขาย (Register)",
    shipping: "จัดส่ง (Shipping)",
    list: "รายการขาย (Sales)",
    cancel: "ยกเลิกรายการขาย (Cancel sale)",
    cancelledOn: "ยกเลิกเมื่อ (Cancelled on)",
    by: "โดย (by)",
    reason: "เหตุผล (Reason)",
  },
  ja: {
    print: "印刷 (Print)",
    receipt: "レシート (Receipt)",
    note: "納品書 A4 (Delivery note)",
    register: "レジに戻る (Register)",
    shipping: "配送 (Shipping)",
    list: "販売履歴 (Sales)",
    cancel: "販売を取り消す (Cancel sale)",
    cancelledOn: "取消日時 (Cancelled on)",
    by: "取消者 (by)",
    reason: "理由 (Reason)",
  },
} as const;

export default async function SalePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  // Cashiers open any sale (to reprint a receipt for a customer); `sale.view` is for people who don't sell.
  const canViewAll = hasPermission(user, "sale.view");
  if (!hasPermission(user, "sale.create") && !canViewAll) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const sale = await getReceipt(id);
  if (!sale) notFound();

  const viewParam = (await searchParams).view;
  const view = (Array.isArray(viewParam) ? viewParam[0] : viewParam) === "note" && sale.delivery ? "note" : "receipt";
  const t = text[lang];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <PrintButton label={t.print} />
        {sale.delivery ? (
          <>
            <Link
              href={`/sales/${sale.id}`}
              replace
              aria-current={view === "receipt" ? "page" : undefined}
              className={buttonClasses(view === "receipt" ? "search" : "neutral")}
            >
              {t.receipt}
            </Link>
            <Link
              href={`/sales/${sale.id}?view=note`}
              replace
              aria-current={view === "note" ? "page" : undefined}
              className={buttonClasses(view === "note" ? "search" : "neutral")}
            >
              {t.note}
            </Link>
          </>
        ) : null}
        {sale.delivery && sale.status === "completed" && hasPermission(user, "sale.create") ? (
          <Link href={`/sales/${sale.id}/shipping`} className={buttonClasses("search")}>{t.shipping}</Link>
        ) : null}
        {sale.status === "completed" && hasPermission(user, "sale.cancel") ? (
          <Link href={`/sales/${sale.id}/cancel`} className={buttonClasses("danger")}>{t.cancel}</Link>
        ) : null}
        {canViewAll ? <Link href="/sales" className={buttonClasses("neutral")}>{t.list}</Link> : null}
        {hasPermission(user, "sale.create") ? (
          <Link href="/pos" className={buttonClasses("neutral")}>{t.register}</Link>
        ) : null}
      </div>
      {sale.cancellation ? (
        <div className="mx-auto max-w-xl rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 print:hidden" data-testid="cancellation">
          <p>
            <span className="font-semibold">{t.cancelledOn}:</span> {formatTokyoDateTime(sale.cancellation.at)}
            {sale.cancellation.byName ? <> · <span className="font-semibold">{t.by}:</span> {sale.cancellation.byName}</> : null}
          </p>
          <p><span className="font-semibold">{t.reason}:</span> {sale.cancellation.reason}</p>
        </div>
      ) : null}
      {view === "note" ? <DeliveryNoteView sale={sale} /> : <ReceiptView sale={sale} />}
    </div>
  );
}
