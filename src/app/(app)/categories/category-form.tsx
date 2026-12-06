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
import { saveCategory } from "@/server/categories/actions";

export type CategoryFormCategory = {
  id: string;
  nameTh: string;
  nameJa: string;
  sortOrder: number;
  isActive: boolean;
};

// The user's language first; English is always the second language.
const text = {
  th: {
    nameTh: "ชื่อภาษาไทย (Thai name)",
    nameJa: "ชื่อภาษาญี่ปุ่น (Japanese name)",
    order: "ลำดับ (Order)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    save: "บันทึก (Save)",
    add: "เพิ่มหมวดหมู่ (Add category)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    infoOrder: "เลขน้อยแสดงก่อน (Lower numbers appear first)",
    infoActive: "ปิดใช้งานแทนการลบ สินค้าเดิมยังคงอยู่ในหมวดหมู่นี้ (Deactivate instead of deleting; existing products keep this category)",
  },
  ja: {
    nameTh: "タイ語名 (Thai name)",
    nameJa: "日本語名 (Japanese name)",
    order: "並び順 (Order)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    save: "保存 (Save)",
    add: "カテゴリを追加 (Add category)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    infoOrder: "小さい数字ほど先に表示されます (Lower numbers appear first)",
    infoActive: "削除ではなく無効にします。既存の商品はこのカテゴリのまま残ります (Deactivate instead of deleting; existing products keep this category)",
  },
} as const;

export function CategoryForm({ lang, category }: { lang: Lang; category?: CategoryFormCategory }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveCategory, initialFormState);

  // After an error the server sends back what was typed; remount the fields so
  // they show it (the form is otherwise reset after every submit).
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;

  return (
    <form action={formAction} className="max-w-3xl space-y-5">
      {category ? <input type="hidden" name="id" value={category.id} /> : null}

      <div key={fieldsKey} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <TextField
          name="nameTh"
          label={t.nameTh}
          defaultValue={v("nameTh", category?.nameTh ?? "")}
          error={state.fieldErrors.nameTh}
          required
          maxLength={200}
        />
        <TextField
          name="nameJa"
          label={t.nameJa}
          defaultValue={v("nameJa", category?.nameJa ?? "")}
          error={state.fieldErrors.nameJa}
          required
          maxLength={200}
        />
        <TextField
          name="sortOrder"
          label={t.order}
          info={t.infoOrder}
          inputMode="numeric"
          defaultValue={v("sortOrder", String(category?.sortOrder ?? 0))}
          error={state.fieldErrors.sortOrder}
        />
        <div className="flex items-end pb-1.5">
          <StatusToggle
            name="isActive"
            labels={{ active: t.active, inactive: t.inactive }}
            info={t.infoActive}
            defaultChecked={
              state.values.isActive !== undefined
                ? state.values.isActive === "on"
                : category
                  ? category.isActive
                  : true
            }
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant={category ? "primary" : "success"} pendingLabel={t.pending}>
          {category ? t.save : t.add}
        </SubmitButton>
        <Link href="/categories" className={buttonClasses("neutral")}>
          {t.cancel}
        </Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
