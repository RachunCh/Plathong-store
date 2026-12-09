"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormStatus, SubmitButton, TextField } from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveSettings } from "@/server/settings/actions";

export type SettingsFormValues = {
  companyNameJa: string;
  companyNameEn: string;
  postalCode: string;
  addressJa: string;
  addressEn: string;
  phone: string;
  email: string | null;
  tNumber: string | null;
};

const text = {
  th: {
    companyNameJa: "ชื่อบริษัท ภาษาญี่ปุ่น (Company name, Japanese)",
    companyNameEn: "ชื่อบริษัท ภาษาอังกฤษ (Company name, English)",
    postalCode: "รหัสไปรษณีย์ (Postal code)",
    phone: "เบอร์โทร (Phone)",
    addressJa: "ที่อยู่ ภาษาญี่ปุ่น (Address, Japanese)",
    addressEn: "ที่อยู่ ภาษาอังกฤษ (Address, English)",
    email: "อีเมล (Email)",
    tNumber: "เลขทะเบียน T (T-number)",
    infoT: "T ตามด้วยเลข 13 หลัก เช่น T1234567890123 ถ้าเว้นว่าง ใบเสร็จจะไม่แสดงบรรทัดนี้ (T plus 13 digits. If empty, receipts leave this line out)",
    save: "บันทึก (Save)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
  },
  ja: {
    companyNameJa: "会社名（日本語） (Company name, Japanese)",
    companyNameEn: "会社名（英語） (Company name, English)",
    postalCode: "郵便番号 (Postal code)",
    phone: "電話番号 (Phone)",
    addressJa: "住所（日本語） (Address, Japanese)",
    addressEn: "住所（英語） (Address, English)",
    email: "メール (Email)",
    tNumber: "登録番号 T (T-number)",
    infoT: "T＋13桁の数字（例：T1234567890123）。空欄の場合、レシートにこの行は印字されません (T plus 13 digits. If empty, receipts leave this line out)",
    save: "保存 (Save)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
  },
} as const;

export function SettingsForm({ lang, settings }: { lang: Lang; settings: SettingsFormValues }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveSettings, initialFormState);

  // After an error the server sends back what was typed; remount the fields to show it.
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: keyof SettingsFormValues) => state.values[name] ?? settings[name] ?? "";

  return (
    <form action={formAction} className="max-w-3xl space-y-5">
      <div key={fieldsKey} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <TextField name="companyNameJa" label={t.companyNameJa} autoComplete="off" maxLength={100} defaultValue={v("companyNameJa")} error={state.fieldErrors.companyNameJa} />
        <TextField name="companyNameEn" label={t.companyNameEn} autoComplete="off" maxLength={100} defaultValue={v("companyNameEn")} error={state.fieldErrors.companyNameEn} />
        <TextField name="postalCode" label={t.postalCode} inputMode="numeric" autoComplete="off" defaultValue={v("postalCode")} error={state.fieldErrors.postalCode} />
        <TextField name="phone" label={t.phone} type="tel" inputMode="tel" autoComplete="off" defaultValue={v("phone")} error={state.fieldErrors.phone} />
        <TextField name="addressJa" label={t.addressJa} autoComplete="off" maxLength={300} defaultValue={v("addressJa")} error={state.fieldErrors.addressJa} className="sm:col-span-2" />
        <TextField name="addressEn" label={t.addressEn} autoComplete="off" maxLength={300} defaultValue={v("addressEn")} error={state.fieldErrors.addressEn} className="sm:col-span-2" />
        <TextField name="email" label={t.email} type="email" autoComplete="off" maxLength={200} defaultValue={v("email")} error={state.fieldErrors.email} />
        <TextField name="tNumber" label={t.tNumber} info={t.infoT} autoComplete="off" maxLength={40} defaultValue={v("tNumber")} error={state.fieldErrors.tNumber} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel={t.pending}>{t.save}</SubmitButton>
        <Link href="/dashboard" className={buttonClasses("neutral")}>{t.cancel}</Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
