"use client";

import { useActionState, useState } from "react";
import { FormStatus, SubmitButton, TextField } from "@/components/form-controls";
import { InfoTip } from "@/components/info-tip";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveStockMovement } from "@/server/stock/actions";

const text = {
  th: {
    modeLabel: "ประเภทรายการ (Type)",
    stockIn: "รับสินค้าเข้า (Stock in)",
    adjust: "ปรับสต็อก (Adjust)",
    inQuantity: "จำนวนที่รับเข้า (Quantity received)",
    countQuantity: "จำนวนที่นับได้จริง (Counted quantity)",
    inNote: "หมายเหตุ ไม่บังคับ (Note, optional)",
    adjustNote: "เหตุผล (Reason)",
    infoMode:
      "รับสินค้าเข้า: บวกจำนวนเพิ่มจากสต็อกเดิม · ปรับสต็อก: ตั้งสต็อกเป็นจำนวนที่นับได้จริง (เช่น ของเสีย ของหาย นับสต็อกใหม่) ต้องระบุเหตุผลเสมอ (Stock in adds to the stock; Adjust sets the stock to the counted quantity and always needs a reason)",
    save: "บันทึก (Save)",
    pending: "กำลังบันทึก… (Saving…)",
  },
  ja: {
    modeLabel: "種別 (Type)",
    stockIn: "入庫 (Stock in)",
    adjust: "在庫調整 (Adjust)",
    inQuantity: "入庫数量 (Quantity received)",
    countQuantity: "実際に数えた数量 (Counted quantity)",
    inNote: "メモ・任意 (Note, optional)",
    adjustNote: "理由 (Reason)",
    infoMode:
      "入庫：現在の在庫に数量を加算します。在庫調整：実際に数えた数量に在庫を合わせます（破損・紛失・棚卸しなど）。理由の入力が必須です (Stock in adds to the stock; Adjust sets the stock to the counted quantity and always needs a reason)",
    save: "保存 (Save)",
    pending: "保存中… (Saving…)",
  },
} as const;

export function StockForm({
  lang,
  productId,
}: {
  lang: Lang;
  productId: string;
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveStockMovement, initialFormState);
  const [mode, setMode] = useState<"stock_in" | "adjustment">("stock_in");

  // After an error the server sends back what was typed; remount the fields so
  // they show it (the form is otherwise reset after every submit).
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string) => state.values[name] ?? "";

  const modes = [
    { value: "stock_in", label: t.stockIn },
    { value: "adjustment", label: t.adjust },
  ] as const;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="productId" value={productId} />
      {/* The chosen mode lives in state and is sent from here. (Radio inputs would be
          reset to "Stock in" by the form reset after every save, while the screen
          still showed "Adjust".) The key re-creates it so a reset keeps the choice. */}
      <input key={mode} type="hidden" name="mode" value={mode} />

      <div className="flex items-center gap-2">
        <div role="radiogroup" aria-label={t.modeLabel} className="inline-flex rounded-xl bg-slate-100 p-1">
          {modes.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={mode === item.value}
              onClick={() => setMode(item.value)}
              className={`cursor-pointer rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
                mode === item.value
                  ? "bg-white text-ink shadow"
                  : "text-slate-500 hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <InfoTip text={t.infoMode} />
      </div>

      <div key={fieldsKey} className="grid gap-4 sm:grid-cols-[18rem_1fr]">
        <TextField
          name="quantity"
          label={mode === "stock_in" ? t.inQuantity : t.countQuantity}
          inputMode="decimal"
          autoComplete="off"
          defaultValue={v("quantity")}
          error={state.fieldErrors.quantity}
        />
        <TextField
          name="note"
          label={mode === "stock_in" ? t.inNote : t.adjustNote}
          autoComplete="off"
          maxLength={500}
          defaultValue={v("note")}
          error={state.fieldErrors.note}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel={t.pending}>
          {t.save}
        </SubmitButton>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
