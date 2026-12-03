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
import { saveCategory } from "@/server/categories/actions";

export type CategoryView = {
  id: string;
  nameTh: string;
  nameJa: string;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
};

// The user's language first; English is always the second language.
const text = {
  th: {
    nameTh: "ชื่อภาษาไทย (Thai name)",
    nameJa: "ชื่อภาษาญี่ปุ่น (Japanese name)",
    order: "ลำดับ (Order)",
    active: "ใช้งาน (Active)",
    save: "บันทึก (Save)",
    add: "เพิ่ม (Add)",
    pending: "กำลังบันทึก… (Saving…)",
    infoOrder: "เลขน้อยแสดงก่อน (Lower numbers appear first)",
    products: (n: number) => `${n} สินค้า (${n} products)`,
  },
  ja: {
    nameTh: "タイ語名 (Thai name)",
    nameJa: "日本語名 (Japanese name)",
    order: "並び順 (Order)",
    active: "有効 (Active)",
    save: "保存 (Save)",
    add: "追加 (Add)",
    pending: "保存中… (Saving…)",
    infoOrder: "小さい数字ほど先に表示されます (Lower numbers appear first)",
    products: (n: number) => `${n}商品 (${n} products)`,
  },
} as const;

export function CategoryForm({ lang, category }: { lang: Lang; category?: CategoryView }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveCategory, initialFormState);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;
  const key = JSON.stringify(state.values);

  return (
    <form action={formAction} className="space-y-3">
      {category ? <input type="hidden" name="id" value={category.id} /> : null}
      <div key={key} className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem]">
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
        <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
          <CheckboxField
            name="isActive"
            label={t.active}
            defaultChecked={
              state.values.isActive !== undefined
                ? state.values.isActive === "on"
                : category
                  ? category.isActive
                  : true
            }
          />
          <SubmitButton variant={category ? "primary" : "success"} pendingLabel={t.pending}>
            {category ? t.save : t.add}
          </SubmitButton>
          {category ? (
            <span className="text-xs text-slate-500">{t.products(category.productCount)}</span>
          ) : null}
          <FormStatus state={state} />
        </div>
      </div>
    </form>
  );
}
