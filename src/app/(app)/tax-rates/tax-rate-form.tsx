"use client";

import { useActionState } from "react";
import {
  CheckboxField,
  FormStatus,
  SubmitButton,
  TextField,
} from "@/components/form-controls";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveTaxRate } from "@/server/tax-rates/actions";

export type TaxRateView = {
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
    save: "บันทึก (Save)",
    add: "เพิ่ม (Add)",
    pending: "กำลังบันทึก… (Saving…)",
    locked: (n: number) =>
      `ใช้กับสินค้า ${n} รายการ จึงเปลี่ยนอัตราไม่ได้ (Used by ${n} product(s), rate locked)`,
  },
  ja: {
    nameTh: "タイ語名 (Thai name)",
    nameJa: "日本語名 (Japanese name)",
    rate: "税率 % (Rate %)",
    active: "有効 (Active)",
    save: "保存 (Save)",
    add: "追加 (Add)",
    pending: "保存中… (Saving…)",
    locked: (n: number) =>
      `${n}件の商品で使用中のため税率は変更できません (Used by ${n} product(s), rate locked)`,
  },
} as const;

export function TaxRateForm({ lang, rate }: { lang: Lang; rate?: TaxRateView }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveTaxRate, initialFormState);
  const locked = Boolean(rate && rate.productCount > 0);

  return (
    <form action={formAction} className="space-y-3">
      {rate ? <input type="hidden" name="id" value={rate.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          key={`nameTh-${state.values.nameTh ?? ""}`}
          name="nameTh"
          label={t.nameTh}
          defaultValue={state.values.nameTh ?? rate?.nameTh}
          error={state.fieldErrors.nameTh}
          required
          maxLength={100}
        />
        <TextField
          key={`nameJa-${state.values.nameJa ?? ""}`}
          name="nameJa"
          label={t.nameJa}
          defaultValue={state.values.nameJa ?? rate?.nameJa}
          error={state.fieldErrors.nameJa}
          required
          maxLength={100}
        />
        <TextField
          key={`rate-${state.values.ratePercentage ?? ""}`}
          name="ratePercentage"
          label={t.rate}
          inputMode="decimal"
          defaultValue={
            state.values.ratePercentage ??
            (rate ? String(Number(rate.ratePercentage)) : undefined)
          }
          error={state.fieldErrors.ratePercentage}
          info={locked && rate ? t.locked(rate.productCount) : undefined}
          readOnly={locked}
          required
        />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <CheckboxField
          key={`active-${state.values.isActive ?? ""}`}
          name="isActive"
          label={t.active}
          defaultChecked={
            state.values.isActive !== undefined
              ? state.values.isActive === "on"
              : rate
                ? rate.isActive
                : true
          }
        />
        <SubmitButton
          variant={rate ? "primary" : "success"}
          icon={rate ? "save" : "plus"}
          pendingLabel={t.pending}
        >
          {rate ? t.save : t.add}
        </SubmitButton>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
