"use client";

import { useActionState } from "react";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { chooseDefaultTaxRate } from "@/server/tax-rates/actions";

const text = {
  th: {
    label: "ตั้งเป็นค่าเริ่มต้น (Make default)",
    inactive: "ต้องเปิดใช้งานก่อนจึงจะตั้งเป็นค่าเริ่มต้นได้ (Activate it first to make it the default)",
  },
  ja: {
    label: "デフォルトにする (Make default)",
    inactive: "有効にしてからデフォルトに設定できます (Activate it first to make it the default)",
  },
} as const;

// One radio per rate (in the list): choosing it saves right away and clears the
// previous default.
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
    <form action={formAction} className="flex flex-col items-center gap-1">
      <input type="hidden" name="id" value={rateId} />
      <input
        type="radio"
        name="defaultTaxRate"
        aria-label={t.label}
        title={isActive ? t.label : t.inactive}
        checked={isDefault}
        disabled={!isActive}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="size-4 cursor-pointer accent-accent disabled:cursor-not-allowed"
      />
      {state.status === "error" ? (
        <span role="status" className="max-w-48 text-center text-[11px] leading-tight text-red-600">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
