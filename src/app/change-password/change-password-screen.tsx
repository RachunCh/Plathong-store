"use client";

import Link from "next/link";
import { useActionState } from "react";
import { AuthFrame, authInputClass, authLabelClass } from "@/components/auth-frame";
import { buttonClasses } from "@/components/pill-button";
import { FormStatus, SubmitButton } from "@/components/form-controls";
import { InfoTip } from "@/components/info-tip";
import { useLanguage } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { changePassword } from "@/server/auth/password-actions";

const text = {
  th: {
    title: "เปลี่ยนรหัสผ่าน",
    subtitle: "ตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ (Choose a new password)",
    current: "รหัสผ่านปัจจุบัน (Current password)",
    password: "รหัสผ่านใหม่ (New password)",
    confirm: "ยืนยันรหัสผ่านใหม่ (Confirm new password)",
    info: "อย่างน้อย 12 ตัวอักษร และต้องไม่เหมือนรหัสผ่านเดิม เมื่อเปลี่ยนแล้วอุปกรณ์อื่นจะถูกออกจากระบบ (At least 12 characters, different from the current one. Other devices are signed out)",
    save: "บันทึกรหัสผ่าน (Save password)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
  },
  ja: {
    title: "パスワードの変更",
    subtitle: "アカウントの新しいパスワードを設定してください (Choose a new password)",
    current: "現在のパスワード (Current password)",
    password: "新しいパスワード (New password)",
    confirm: "新しいパスワード（確認） (Confirm new password)",
    info: "12文字以上で、現在のパスワードと異なるものにしてください。変更後、他の端末はログアウトされます (At least 12 characters, different from the current one. Other devices are signed out)",
    save: "パスワードを保存 (Save password)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
  },
} as const;

export function ChangePasswordScreen() {
  const lang = useLanguage();
  const t = text[lang];
  const [state, formAction] = useActionState(changePassword, initialFormState);

  const field = (id: string, label: string, error?: string, info?: string, autoComplete = "new-password") => (
    <div>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className={authLabelClass}>{label}</label>
        {info ? <InfoTip text={info} /> : null}
      </div>
      <input
        id={id}
        name={id}
        type="password"
        autoComplete={autoComplete}
        required
        maxLength={72}
        className={authInputClass}
      />
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );

  return (
    <AuthFrame lang={lang} title={t.title} subtitle={t.subtitle}>
      <form action={formAction} className="space-y-5">
        <input type="hidden" name="lang" value={lang} />
        {field("current", t.current, state.fieldErrors.current, undefined, "current-password")}
        {field("password", t.password, state.fieldErrors.password, t.info)}
        {field("confirm", t.confirm, state.fieldErrors.confirm)}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant="primary" pendingLabel={t.pending}>{t.save}</SubmitButton>
          <Link href="/dashboard" className={buttonClasses("neutral")}>{t.cancel}</Link>
        </div>
        <FormStatus state={state} />
      </form>
    </AuthFrame>
  );
}
