"use client";

import { useActionState } from "react";
import { FormStatus } from "@/components/form-controls";
import { InfoTip } from "@/components/info-tip";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { chooseDefaultTaxRate } from "@/server/tax-rates/actions";

const text = {
  th: {
    label: "ค่าเริ่มต้น (Default)",
    info: "สินค้าใหม่จะเริ่มต้นด้วยอัตราภาษีนี้ (เลือกได้เพียงหนึ่งอัตรา และต้องเปิดใช้งานอยู่) เปลี่ยนอัตราของสินค้าแต่ละรายการได้ตามปกติ (New products start with this rate. Only one can be the default and it must be active. Each product's rate can still be changed)",
    inactive: "ต้องเปิดใช้งานก่อนจึงจะตั้งเป็นค่าเริ่มต้นได้ (Activate it first to make it the default)",
  },
  ja: {
    label: "デフォルト (Default)",
    info: "新しい商品はこの税率で始まります（1つだけ選べ、有効である必要があります）。商品ごとの税率は通常どおり変更できます (New products start with this rate. Only one can be the default and it must be active. Each product's rate can still be changed)",
    inactive: "有効にしてからデフォルトに設定できます (Activate it first to make it the default)",
  },
} as const;

// One radio per rate: choosing it saves right away and clears the previous
// default. Sits outside the rate's edit form (forms can't be nested).
export function DefaultRateRadio({
  lang,
  rateId,
  isDefault,
  isActive,
}: {
  lang: Lang;
  rateId: string;
  isDefault: boolean;
  isActive: boolean;
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(chooseDefaultTaxRate, initialFormState);

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={rateId} />
      <label
        className={`inline-flex items-center gap-2 text-sm font-semibold ${
          isActive ? "cursor-pointer" : "cursor-not-allowed text-slate-400"
        }`}
        title={isActive ? undefined : t.inactive}
      >
        <input
          type="radio"
          name="defaultTaxRate"
          checked={isDefault}
          disabled={!isActive}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
          className="size-4 accent-accent"
        />
        {t.label}
      </label>
      <InfoTip text={t.info} />
      <FormStatus state={state} />
    </form>
  );
}
