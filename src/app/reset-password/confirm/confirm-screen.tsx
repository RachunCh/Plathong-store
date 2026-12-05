"use client";

import Link from "next/link";
import { useActionState } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { FormStatus, SubmitButton } from "@/components/form-controls";
import { useLanguage } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { confirmRecovery } from "@/server/auth/password-actions";

const text = {
  th: {
    title: "ตั้งรหัสผ่านใหม่",
    subtitle: "กดปุ่มด้านล่างเพื่อดำเนินการต่อ (Continue to set a new password)",
    next: "ดำเนินการต่อ (Continue)",
    pending: "กำลังตรวจสอบ… (Checking…)",
    again: "ขอลิงก์ใหม่ (Request a new link)",
  },
  ja: {
    title: "パスワードの再設定",
    subtitle: "下のボタンを押して続行してください (Continue to set a new password)",
    next: "続行 (Continue)",
    pending: "確認中… (Checking…)",
    again: "新しいリンクをリクエスト (Request a new link)",
  },
} as const;

export function ConfirmScreen({
  tokenHash,
  type,
  code,
}: {
  tokenHash: string;
  type: string;
  code: string;
}) {
  const lang = useLanguage();
  const t = text[lang];
  const [state, formAction] = useActionState(confirmRecovery, initialFormState);

  return (
    <AuthFrame lang={lang} title={t.title} subtitle={t.subtitle}>
      <form action={formAction} className="space-y-5">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="code" value={code} />
        <SubmitButton variant="primary" pendingLabel={t.pending}>{t.next}</SubmitButton>
        <FormStatus state={state} />
      </form>
      {state.status === "error" ? (
        <Link href="/forgot-password" className="inline-block text-sm font-semibold text-accent hover:underline">
          {t.again}
        </Link>
      ) : null}
    </AuthFrame>
  );
}
