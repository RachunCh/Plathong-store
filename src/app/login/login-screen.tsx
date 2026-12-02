"use client";

import { useActionState, useRef, useState, useSyncExternalStore } from "react";
import { Brand } from "@/components/brand";
import { login, type LoginState } from "@/server/auth/actions";

type Lang = "th" | "ja";

const REMEMBER_KEY = "plathong.staffEmail";

const text = {
  th: {
    subtitle: "ระบบจัดการร้านค้า & POS มาตรฐานญี่ปุ่น",
    badge: "ระบบภายในสำหรับพนักงาน (Internal Staff Only)",
    title: "เข้าสู่ระบบจัดการร้านค้า",
    heroSub: "Plathong Asian Food · ระบบจัดการร้านค้า & POS มาตรฐานญี่ปุ่น",
    emailLabel: "อีเมลพนักงาน (Staff Email)",
    emailPlaceholder: "ระบุอีเมลพนักงาน",
    emailHint:
      "พนักงานแต่ละคนใช้บัญชีเฉพาะบุคคล เพื่อบันทึกประวัติการใช้งาน (Audit Log) อย่างโปร่งใส",
    passwordLabel: "รหัสผ่าน (Password)",
    passwordPlaceholder: "กรอกรหัสผ่านของคุณ",
    remember: "จดจำอีเมลบนเครื่องนี้ (Remember email on this terminal)",
    submit: "เข้าสู่ระบบ / ログイン",
    pending: "กำลังเข้าสู่ระบบ… / ログイン中…",
    footer: "ไม่มีระบบสมัครสมาชิกสาธารณะ · สร้างบัญชีโดย Admin เท่านั้น",
    show: "แสดงรหัสผ่าน",
    hide: "ซ่อนรหัสผ่าน",
  },
  ja: {
    subtitle: "日本基準の店舗管理・POSシステム",
    badge: "スタッフ専用の社内システム (Internal Staff Only)",
    title: "店舗管理システムにログイン",
    heroSub: "Plathong Asian Food · 日本基準の店舗管理・POSシステム",
    emailLabel: "スタッフのメールアドレス (Staff Email)",
    emailPlaceholder: "メールアドレスを入力",
    emailHint:
      "スタッフごとに個別のアカウントを使用し、操作履歴 (監査ログ) を透明に記録します。",
    passwordLabel: "パスワード (Password)",
    passwordPlaceholder: "パスワードを入力",
    remember: "この端末にメールアドレスを保存 (Remember email)",
    submit: "ログイン / เข้าสู่ระบบ",
    pending: "ログイン中… / กำลังเข้าสู่ระบบ…",
    footer: "一般の会員登録はありません · アカウントは管理者のみ作成できます",
    show: "パスワードを表示",
    hide: "パスワードを隠す",
  },
} as const;

const subscribeNothing = () => () => {};

function readSavedEmail() {
  try {
    return window.localStorage.getItem(REMEMBER_KEY) ?? "";
  } catch {
    return "";
  }
}

const initialState: LoginState = { message: "" };

export function LoginScreen() {
  const [lang, setLang] = useState<Lang>("th");
  const [showPassword, setShowPassword] = useState(false);
  const [state, formAction, pending] = useActionState(login, initialState);
  const rememberRef = useRef<HTMLInputElement>(null);
  const t = text[lang];

  // The saved email only exists in the browser; the server render uses "".
  const savedEmail = useSyncExternalStore(
    subscribeNothing,
    readSavedEmail,
    () => "",
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    try {
      if (rememberRef.current?.checked && email) {
        window.localStorage.setItem(REMEMBER_KEY, email.trim());
      } else {
        window.localStorage.removeItem(REMEMBER_KEY);
      }
    } catch {
      // Storage can be unavailable (private mode); remembering is optional.
    }
  };

  return (
    <div className="mx-auto w-full max-w-md">
      <header className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-white/80 p-3 shadow-sm backdrop-blur">
        <Brand subtitle={t.subtitle} />
        <div
          role="group"
          aria-label="Language"
          className="flex shrink-0 rounded-xl border border-slate-200 bg-white p-1"
        >
          {(["th", "ja"] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              aria-pressed={lang === code}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                lang === code
                  ? "bg-ink text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {code === "th" ? "ไทย" : "日本語"}
            </button>
          ))}
        </div>
      </header>

      <section className="overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-slate-200">
        <div className="bg-ink px-6 py-7 text-white">
          <p className="inline-flex items-center gap-2 rounded-full border border-slate-600 bg-ink-soft px-3 py-1 text-xs font-medium text-slate-200">
            <span className="size-2 rounded-full bg-success" />
            {t.badge}
          </p>
          <h1 className="mt-5 text-2xl font-bold leading-snug">{t.title}</h1>
          <p className="mt-1 text-sm leading-relaxed text-slate-300">
            {t.heroSub}
          </p>
        </div>

        <form
          action={formAction}
          onSubmit={handleSubmit}
          className="space-y-5 px-6 py-7"
        >
          <div>
            <label htmlFor="email" className="block text-sm font-bold">
              {t.emailLabel}
            </label>
            <div className="relative mt-2">
              <IdIcon className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
              <input
                key={state.email ?? savedEmail}
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                required
                maxLength={254}
                defaultValue={state.email ?? savedEmail}
                placeholder={t.emailPlaceholder}
                className="w-full rounded-2xl border border-line bg-white py-3.5 pl-12 pr-4 outline-none transition placeholder:text-slate-400 focus:border-accent focus:ring-4 focus:ring-accent/15"
              />
            </div>
            <p className="mt-2 flex gap-2 text-xs leading-relaxed text-slate-500">
              <DocIcon className="mt-0.5 size-4 shrink-0 text-accent" />
              {t.emailHint}
            </p>
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-bold">
              {t.passwordLabel}
            </label>
            <div className="relative mt-2">
              <LockIcon className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                maxLength={256}
                placeholder={t.passwordPlaceholder}
                className="w-full rounded-2xl border border-line bg-white py-3.5 pl-12 pr-12 outline-none transition placeholder:text-slate-400 focus:border-accent focus:ring-4 focus:ring-accent/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? t.hide : t.show}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <EyeIcon open={showPassword} className="size-5" />
              </button>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-700">
            <input
              key={savedEmail}
              ref={rememberRef}
              type="checkbox"
              defaultChecked={Boolean(savedEmail)}
              className="mt-0.5 size-5 shrink-0 accent-accent"
            />
            <span>{t.remember}</span>
          </label>

          <p aria-live="polite" className="min-h-5 text-sm text-red-600">
            {state.message}
          </p>

          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-2xl bg-ink px-4 py-3.5 font-bold text-white shadow-md transition hover:bg-ink-soft disabled:opacity-60"
          >
            {pending ? t.pending : t.submit}
          </button>

          <div className="flex items-start justify-between gap-4 border-t border-slate-200 pt-4 text-xs text-slate-500">
            <p className="flex gap-2">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-slate-400" />
              {t.footer}
            </p>
            <span className="shrink-0 text-right font-mono text-[11px] leading-tight text-slate-400">
              HttpOnly
              <br />
              JWT
            </span>
          </div>
        </form>
      </section>
    </div>
  );
}

type IconProps = { className?: string };

function IdIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className} aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6 16c.5-1.6 1.7-2.4 3-2.4s2.5.8 3 2.4M14.5 10h4M14.5 13.5h3" strokeLinecap="round" />
    </svg>
  );
}

function LockIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className} aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="9.5" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" strokeLinecap="round" />
    </svg>
  );
}

function DocIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <path d="M7 3h7l5 5v13H7z" strokeLinejoin="round" />
      <path d="M14 3v5h5M10 13h6M10 17h6" strokeLinecap="round" />
    </svg>
  );
}

function EyeIcon({ open, className }: IconProps & { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className} aria-hidden="true">
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" />
      {open ? null : <path d="M4 4l16 16" strokeLinecap="round" />}
    </svg>
  );
}
