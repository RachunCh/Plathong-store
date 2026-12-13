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
import { savePackName } from "@/server/pack-names/actions";

export type PackNameFormItem = {
  id: string;
  nameTh: string;
  nameJa: string;
  isActive: boolean;
};

// The user's language first; English is always the second language.
const text = {
  th: {
    nameTh: "ชื่อภาษาไทย (Thai name)",
    nameJa: "ชื่อภาษาญี่ปุ่น (Japanese name)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    save: "บันทึก (Save)",
    add: "เพิ่มหน่วยสินค้า (Add pack name)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    infoActive: "ปิดใช้งานแทนการลบ สินค้าที่ใช้ชื่อนี้อยู่ยังใช้ต่อได้ แต่เลือกกับสินค้าใหม่ไม่ได้ (Deactivate instead of deleting; products already using this name keep it, but it can no longer be picked for new ones)",
  },
  ja: {
    nameTh: "タイ語名 (Thai name)",
    nameJa: "日本語名 (Japanese name)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    save: "保存 (Save)",
    add: "パック名を追加 (Add pack name)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    infoActive: "削除ではなく無効にします。すでに使っている商品はそのまま使えますが、新しく選ぶことはできません (Deactivate instead of deleting; products already using this name keep it, but it can no longer be picked for new ones)",
  },
} as const;

export function PackNameForm({ lang, packName }: { lang: Lang; packName?: PackNameFormItem }) {
  const t = text[lang];
  const [state, formAction] = useActionState(savePackName, initialFormState);

  // After an error the server sends back what was typed; remount the fields so
  // they show it (the form is otherwise reset after every submit).
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;

  return (
    <form action={formAction} className="max-w-3xl space-y-5">
      {packName ? <input type="hidden" name="id" value={packName.id} /> : null}

      <div key={fieldsKey} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <TextField
          name="nameTh"
          label={t.nameTh}
          defaultValue={v("nameTh", packName?.nameTh ?? "")}
          error={state.fieldErrors.nameTh}
          required
          maxLength={200}
        />
        <TextField
          name="nameJa"
          label={t.nameJa}
          defaultValue={v("nameJa", packName?.nameJa ?? "")}
          error={state.fieldErrors.nameJa}
          required
          maxLength={200}
        />
        <div className="flex items-end pb-1.5">
          <StatusToggle
            name="isActive"
            labels={{ active: t.active, inactive: t.inactive }}
            info={t.infoActive}
            defaultChecked={
              state.values.isActive !== undefined
                ? state.values.isActive === "on"
                : packName
                  ? packName.isActive
                  : true
            }
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant={packName ? "primary" : "success"} pendingLabel={t.pending}>
          {packName ? t.save : t.add}
        </SubmitButton>
        <Link href="/pack-names" className={buttonClasses("neutral")}>
          {t.cancel}
        </Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
