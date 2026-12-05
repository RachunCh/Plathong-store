"use client";

import Link from "next/link";
import { useActionState } from "react";
import { AuthFrame, authInputClass, authLabelClass } from "@/components/auth-frame";
import { FormStatus, SubmitButton } from "@/components/form-controls";
import { useLanguage } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { requestPasswordReset } from "@/server/auth/password-actions";

const text = {
  th: {
    title: "ลืมรหัสผ่าน",
    subtitle: "กรอกอีเมลของคุณ เราจะส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ให้ (Forgot password)",
    email: "อีเมลพนักงาน (Staff Email)",
    placeholder: "ระบุอีเมลพนักงาน (Enter staff email)",
    send: "ส่งลิงก์ (Send link)",
    pending: "กำลังส่ง… (Sending…)",
    back: "← กลับไปหน้าเข้าสู่ระบบ (Back to log in)",
    other: "ใช้อีเมลอื่น (Use a different email)",
  },
  ja: {
    title: "パスワードをお忘れの場合",
    subtitle: "メールアドレスを入力してください。パスワード再設定のリンクをお送りします (Forgot password)",
    email: "スタッフのメールアドレス (Staff Email)",
    placeholder: "メールアドレスを入力 (Enter staff email)",
    send: "リンクを送信 (Send link)",
    pending: "送信中… (Sending…)",
    back: "← ログイン画面へ戻る (Back to log in)",
    other: "別のメールアドレスを使う (Use a different email)",
  },
} as const;

export function ForgotScreen() {
  const lang = useLanguage();
  const t = text[lang];
  const [state, formAction] = useActionState(requestPasswordReset, initialFormState);

  return (
    <AuthFrame lang={lang} title={t.title} subtitle={t.subtitle}>
      {state.status === "success" ? (
        // The form is gone once the link is sent, so it can't be pressed again.
        <div className="space-y-4">
          <FormStatus state={state} />
          {/* A plain link (full page load) gives a fresh form for another email. */}
          <a href="/forgot-password" className="inline-block text-sm font-semibold text-slate-500 hover:underline">
            {t.other}
          </a>
        </div>
      ) : (
        <form action={formAction} className="space-y-5">
          <input type="hidden" name="lang" value={lang} />
          <div>
            <label htmlFor="email" className={authLabelClass}>{t.email}</label>
            <input
              key={state.values.email ?? ""}
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              required
              maxLength={254}
              defaultValue={state.values.email ?? ""}
              placeholder={t.placeholder}
              className={authInputClass}
            />
            {state.fieldErrors.email ? (
              <p className="mt-1 text-xs text-red-600">{state.fieldErrors.email}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton variant="primary" pendingLabel={t.pending}>{t.send}</SubmitButton>
          </div>
          <FormStatus state={state} />
        </form>
      )}
      <Link href="/login" className="inline-block text-sm font-semibold text-accent hover:underline">
        {t.back}
      </Link>
    </AuthFrame>
  );
}
