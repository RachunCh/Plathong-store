"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  FormStatus,
  StatusToggle,
  SubmitButton,
  TextField,
} from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveTaxRate } from "@/server/tax-rates/actions";

export type TaxRateFormRate = {
  id: string;
  nameTh: string;
  nameJa: string;
  ratePercentage: string;
  isActive: boolean;
  productCount: number;
};

// The user's language first; English is always the second language.
const text = {
  th: {
    nameTh: "ชื่อภาษาไทย (Thai name)",
    nameJa: "ชื่อภาษาญี่ปุ่น (Japanese name)",
    rate: "อัตราภาษี % (Rate %)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    save: "บันทึก (Save)",
    add: "เพิ่มอัตราภาษี (Add tax rate)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    infoActive: "ปิดใช้งานแทนการลบ อัตราที่ปิดจะเลือกให้สินค้าใหม่ไม่ได้ (Deactivate instead of deleting; an inactive rate can't be given to new products)",
    locked: (n: number) =>
      `ใช้กับสินค้า ${n} รายการ จึงเปลี่ยนอัตราไม่ได้ ให้สร้างอัตราใหม่แทน (Used by ${n} product(s), so the rate is locked. Create a new rate instead)`,
  },
  ja: {
    nameTh: "タイ語名 (Thai name)",
    nameJa: "日本語名 (Japanese name)",
    rate: "税率 % (Rate %)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    save: "保存 (Save)",
    add: "税率を追加 (Add tax rate)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    infoActive: "削除ではなく無効にします。無効な税率は新しい商品に設定できません (Deactivate instead of deleting; an inactive rate can't be given to new products)",
    locked: (n: number) =>
      `${n}件の商品で使用中のため税率は変更できません。新しい税率を作成してください (Used by ${n} product(s), so the rate is locked. Create a new rate instead)`,
  },
} as const;

export function TaxRateForm({ lang, rate }: { lang: Lang; rate?: TaxRateFormRate }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveTaxRate, initialFormState);
  const locked = Boolean(rate && rate.productCount > 0);

  // After an error the server sends back what was typed; remount the fields so
  // they show it (the form is otherwise reset after every submit).
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;

  return (
    <form action={formAction} className="max-w-3xl space-y-5">
      {rate ? <input type="hidden" name="id" value={rate.id} /> : null}

      <div key={fieldsKey} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <TextField
          name="nameTh"
          label={t.nameTh}
          defaultValue={v("nameTh", rate?.nameTh ?? "")}
          error={state.fieldErrors.nameTh}
          required
          maxLength={100}
        />
        <TextField
          name="nameJa"
          label={t.nameJa}
          defaultValue={v("nameJa", rate?.nameJa ?? "")}
          error={state.fieldErrors.nameJa}
          required
          maxLength={100}
        />
        <TextField
          name="ratePercentage"
          label={t.rate}
          inputMode="decimal"
          defaultValue={v("ratePercentage", rate ? String(Number(rate.ratePercentage)) : "")}
          error={state.fieldErrors.ratePercentage}
          info={locked && rate ? t.locked(rate.productCount) : undefined}
          readOnly={locked}
          required
        />
        <div className="flex items-end pb-1.5">
          <StatusToggle
            name="isActive"
            labels={{ active: t.active, inactive: t.inactive }}
            info={t.infoActive}
            defaultChecked={
              state.values.isActive !== undefined
                ? state.values.isActive === "on"
                : rate
                  ? rate.isActive
                  : true
            }
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant={rate ? "primary" : "success"} pendingLabel={t.pending}>
          {rate ? t.save : t.add}
        </SubmitButton>
        <Link href="/tax-rates" className={buttonClasses("neutral")}>
          {t.cancel}
        </Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
