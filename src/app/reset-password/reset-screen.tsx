"use client";

import Link from "next/link";
import { useActionState } from "react";
import { AuthFrame, authInputClass, authLabelClass } from "@/components/auth-frame";
import { FormStatus, SubmitButton } from "@/components/form-controls";
import { InfoTip } from "@/components/info-tip";
import { useLanguage } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { updatePassword } from "@/server/auth/password-actions";

const text = {
  th: {
    title: "ตั้งรหัสผ่านใหม่",
    subtitle: "ตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ (Set a new password)",
    password: "รหัสผ่านใหม่ (New password)",
    confirm: "ยืนยันรหัสผ่าน (Confirm password)",
    info: "อย่างน้อย 12 ตัวอักษร และต้องไม่เหมือนรหัสผ่านเดิม เมื่อเปลี่ยนแล้วจะออกจากระบบทุกอุปกรณ์ (At least 12 characters, different from the old one. You'll be signed out everywhere)",
    save: "บันทึกรหัสผ่าน (Save password)",
    pending: "กำลังบันทึก… (Saving…)",
    login: "ไปหน้าเข้าสู่ระบบ (Go to log in)",
  },
  ja: {
    title: "新しいパスワード",
    subtitle: "アカウントの新しいパスワードを設定してください (Set a new password)",
    password: "新しいパスワード (New password)",
    confirm: "パスワード確認 (Confirm password)",
    info: "12文字以上で、以前のパスワードと異なるものにしてください。変更後はすべての端末からログアウトされます (At least 12 characters, different from the old one. You'll be signed out everywhere)",
    save: "パスワードを保存 (Save password)",
    pending: "保存中… (Saving…)",
    login: "ログイン画面へ (Go to log in)",
  },
} as const;

export function ResetScreen() {
  const lang = useLanguage();
  const t = text[lang];
  const [state, formAction] = useActionState(updatePassword, initialFormState);
  const done = state.status === "success";

  return (
    <AuthFrame lang={lang} title={t.title} subtitle={t.subtitle}>
      {done ? (
        <div className="space-y-5">
          <FormStatus state={state} />
          <Link href="/login" className="inline-block text-sm font-semibold text-accent hover:underline">
            {t.login}
          </Link>
        </div>
      ) : (
        <form action={formAction} className="space-y-5">
          <input type="hidden" name="lang" value={lang} />
          <div>
            <div className="flex items-center gap-2">
              <label htmlFor="password" className={authLabelClass}>{t.password}</label>
              <InfoTip text={t.info} />
            </div>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              maxLength={72}
              className={authInputClass}
            />
            {state.fieldErrors.password ? (
              <p className="mt-1 text-xs text-red-600">{state.fieldErrors.password}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="confirm" className={authLabelClass}>{t.confirm}</label>
            <input
              id="confirm"
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
              maxLength={72}
              className={authInputClass}
            />
            {state.fieldErrors.confirm ? (
              <p className="mt-1 text-xs text-red-600">{state.fieldErrors.confirm}</p>
            ) : null}
          </div>
          <SubmitButton variant="primary" pendingLabel={t.pending}>{t.save}</SubmitButton>
          <FormStatus state={state} />
          {state.status === "error" && Object.keys(state.fieldErrors).length === 0 ? (
            <Link href="/forgot-password" className="inline-block text-sm font-semibold text-accent hover:underline">
              {lang === "th" ? "ขอลิงก์ใหม่ (Request a new link)" : "新しいリンクをリクエスト (Request a new link)"}
            </Link>
          ) : null}
        </form>
      )}
    </AuthFrame>
  );
}
