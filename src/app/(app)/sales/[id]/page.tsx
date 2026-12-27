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
import { Icon } from "@/components/panel";
import { HistoryButton } from "./history-button";
import { type NoteRow, NotesButton } from "./notes-button";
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
    edit: "แก้ไขสินค้า (Edit items)",
    savedEdited: "บันทึกการแก้ไขแล้ว (Changes saved)",
    notesTitle: "เหตุผล (Reasons)",
    historyTitle: "ประวัติการแก้ไข (Change history)",
    historyRow: (n: number) => `การแก้ไขครั้งที่ ${n} (Change ${n})`,
    historyTotal: "ยอดรวม (Total)",
    close: "ปิด (Close)",
    cancelledOn: "ยกเลิกเมื่อ (Cancelled on)",
    by: "โดย (by)",
    reason: "เหตุผล (Reason)",
    discountReason: "เหตุผลที่ให้ส่วนลด (Why a discount was given)",
    freeNote: "หมายเหตุการให้ฟรี (Why items were given free)",
  },
  ja: {
    print: "印刷 (Print)",
    receipt: "レシート (Receipt)",
    note: "納品書 A4 (Delivery note)",
    register: "レジに戻る (Register)",
    shipping: "配送 (Shipping)",
    list: "販売履歴 (Sales)",
    cancel: "販売を取り消す (Cancel sale)",
    edit: "商品を変更 (Edit items)",
    savedEdited: "変更を保存しました (Changes saved)",
    notesTitle: "理由 (Reasons)",
    historyTitle: "変更履歴 (Change history)",
    historyRow: (n: number) => `第${n}回の訂正 (Change ${n})`,
    historyTotal: "合計 (Total)",
    close: "閉じる (Close)",
    cancelledOn: "取消日時 (Cancelled on)",
    by: "取消者 (by)",
    reason: "理由 (Reason)",
    discountReason: "割引の理由 (Why a discount was given)",
    freeNote: "無償提供のメモ (Why items were given free)",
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
  // The reasons for a free item or a discount: in a window behind a button, so they never push the paper down.
  const notes: NoteRow[] = [
    ...(sale.free?.note ? [{ label: t.freeNote, text: sale.free.note, tone: "emerald" as const, testId: "free-note-screen" }] : []),
    ...(sale.discountNote ? [{ label: t.discountReason, text: sale.discountNote, tone: "amber" as const, testId: "discount-note" }] : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <PrintButton label={t.print} />
        {sale.delivery ? (
          // Which paper is on screen: two bordered buttons, the open one is tinted and outlined in indigo.
          <div className="inline-flex gap-2" role="group">
            {([["receipt", `/sales/${sale.id}`, "receipt", t.receipt], ["note", `/sales/${sale.id}?view=note`, "file", t.note]] as const).map(([key, href, icon, label]) => (
              <Link
                key={key}
                href={href}
                replace
                aria-current={view === key ? "page" : undefined}
                className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold shadow-sm transition ${view === key ? "border-indigo-500 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-300" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
              >
                <Icon name={icon} className="size-3.5" />
                {label}
              </Link>
            ))}
          </div>
        ) : null}
        {sale.delivery && sale.paymentMethod === "cod" && sale.status === "completed" && sale.deliveryStatus === "preparing" && hasPermission(user, "sale.edit") ? (
          <Link href={`/sales/${sale.id}/edit`} className={buttonClasses("primary")}><Icon name="list" className="size-3.5" />{t.edit}</Link>
        ) : null}
        {sale.delivery && sale.status === "completed" && hasPermission(user, "sale.create") ? (
          <Link href={`/sales/${sale.id}/shipping`} className={buttonClasses("warning")}><Icon name="truck" className="size-3.5" />{t.shipping}</Link>
        ) : null}
        {sale.status === "completed" && hasPermission(user, "sale.cancel") ? (
          <Link href={`/sales/${sale.id}/cancel`} className={buttonClasses("danger")}><Icon name="ban" className="size-3.5" />{t.cancel}</Link>
        ) : null}
        {notes.length > 0 ? <NotesButton label={t.notesTitle} closeLabel={t.close} rows={notes} /> : null}
        {sale.revisions.length > 0 ? (
          <HistoryButton
            label={t.historyTitle}
            closeLabel={t.close}
            fromLabel={t.historyTotal}
            // Each version's total, and what the order became (the next version's total, or its total now).
            rows={sale.revisions.map((row, index) => ({
              title: t.historyRow(row.revision + 1),
              when: `${formatTokyoDateTime(row.editedAt)}${row.editedByName ? ` · ${row.editedByName}` : ""}`,
              from: `¥${row.total.toLocaleString("ja-JP")}`,
              to: `¥${(sale.revisions[index + 1]?.total ?? sale.total).toLocaleString("ja-JP")}`,
            }))}
          />
        ) : null}
        {canViewAll ? <Link href="/sales" className={buttonClasses("ghost")}><Icon name="list" className="size-3.5" />{t.list}</Link> : null}
        {hasPermission(user, "sale.create") ? (
          <Link href="/pos" className={buttonClasses("ghost")}><Icon name="cart" className="size-3.5" />{t.register}</Link>
        ) : null}
      </div>
      {(await searchParams).saved === "edited" ? (
        <p role="status" className="mx-auto max-w-xl rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 print:hidden">{t.savedEdited}</p>
      ) : null}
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
