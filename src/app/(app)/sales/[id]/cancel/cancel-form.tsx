"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormStatus, SubmitButton, TextField } from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { formatQuantity, yen } from "@/lib/receipt";
import { initialFormState } from "@/server/action-state";
import { cancelSaleAction } from "@/server/sales/cancel-actions";

export type CancelFormSale = {
  id: string;
  receiptNumber: string;
  total: number;
  items: { id: string; sku: string; name: string; quantity: number; soldByWeight: boolean }[];
};

const text = {
  th: {
    receipt: "เลขที่ใบเสร็จ (Receipt no.)",
    total: "ยอดรวม (Total)",
    returns: "สินค้าที่จะคืนเข้าสต็อก (Goes back into stock)",
    reason: "เหตุผลที่ยกเลิก (Reason)",
    infoReason: "ต้องกรอก เช่น ลูกค้าเปลี่ยนใจ คีย์ผิด ลูกค้ายกเลิกออเดอร์ จะบันทึกไว้ในประวัติและบันทึกการตรวจสอบ (Required, e.g. the customer changed their mind or it was entered by mistake. It is kept on the sale and in the audit log)",
    warning: "การยกเลิกจะคืนสินค้าเข้าสต็อกทันที และย้อนกลับไม่ได้ รายการขายยังอยู่ในระบบโดยมีสถานะ 'ยกเลิก' (Cancelling puts the items back in stock at once and can't be undone. The sale stays on record, marked cancelled)",
    cancelSale: "ยกเลิกรายการขายนี้ (Cancel this sale)",
    pending: "กำลังยกเลิก… (Cancelling…)",
    back: "ไม่ยกเลิก กลับ (Keep it, go back)",
  },
  ja: {
    receipt: "レシート番号 (Receipt no.)",
    total: "合計 (Total)",
    returns: "在庫に戻る商品 (Goes back into stock)",
    reason: "取り消しの理由 (Reason)",
    infoReason: "必須です。例：お客様の都合、入力ミス。販売と監査ログに記録されます (Required, e.g. the customer changed their mind or it was entered by mistake. It is kept on the sale and in the audit log)",
    warning: "取り消すと商品はすぐに在庫へ戻り、元に戻せません。販売の記録は「取消済み」として残ります (Cancelling puts the items back in stock at once and can't be undone. The sale stays on record, marked cancelled)",
    cancelSale: "この販売を取り消す (Cancel this sale)",
    pending: "取り消し中… (Cancelling…)",
    back: "取り消さずに戻る (Keep it, go back)",
  },
} as const;

export function CancelForm({ lang, sale }: { lang: Lang; sale: CancelFormSale }) {
  const t = text[lang];
  const [state, formAction] = useActionState(cancelSaleAction, initialFormState);
  const fieldsKey = JSON.stringify(state.values);

  return (
    <form action={formAction} className="max-w-2xl space-y-5">
      <input type="hidden" name="id" value={sale.id} />

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm" data-testid="cancel-summary">
        <p>
          <span className="text-slate-500">{t.receipt}: </span>
          <span className="font-mono font-semibold">{sale.receiptNumber}</span>
          <span className="ml-4 text-slate-500">{t.total}: </span>
          <span className="font-semibold">{yen(sale.total)}</span>
        </p>
        <div>
          <p className="font-semibold">{t.returns}</p>
          <ul className="mt-1 divide-y divide-slate-100">
            {sale.items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3 py-1">
                <span className="min-w-0 truncate">
                  <span className="font-mono text-xs text-slate-500">{item.sku}</span> {item.name}
                </span>
                <span className="shrink-0 font-semibold tabular-nums">+{formatQuantity(item.quantity)}{item.soldByWeight ? " kg" : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div key={fieldsKey} className="rounded-2xl border border-slate-200 bg-white p-5">
        <TextField
          name="reason"
          label={t.reason}
          info={t.infoReason}
          autoComplete="off"
          maxLength={500}
          required
          defaultValue={state.values.reason ?? ""}
          error={state.fieldErrors.reason}
        />
      </div>

      <p className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900">{t.warning}</p>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="danger" pendingLabel={t.pending}>{t.cancelSale}</SubmitButton>
        <Link href={`/sales/${sale.id}`} className={buttonClasses("neutral")}>{t.back}</Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
