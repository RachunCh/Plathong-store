"use client";

import { type Lang, setLanguage } from "@/lib/language";

const OPTIONS: { code: Lang; label: string }[] = [
  { code: "th", label: "ไทย" },
  { code: "ja", label: "日本語" },
];

// `onChange` lets the signed-in app save the choice on the user's profile;
// without it the choice is kept in the browser (login and home pages).
export function LanguageToggle({
  lang,
  onChange,
  disabled,
}: {
  lang: Lang;
  onChange?: (code: Lang) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="Language"
      className="flex shrink-0 rounded-xl border border-slate-200 bg-white p-1"
    >
      {OPTIONS.map(({ code, label }) => (
        <button
          key={code}
          type="button"
          disabled={disabled}
          onClick={() => (onChange ? onChange(code) : setLanguage(code))}
          aria-pressed={lang === code}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:opacity-60 ${
            lang === code
              ? "bg-ink text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
