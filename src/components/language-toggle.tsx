"use client";

import { type Lang, setLanguage } from "@/lib/language";

const OPTIONS: { code: Lang; label: string }[] = [
  { code: "th", label: "ไทย" },
  { code: "ja", label: "日本語" },
];

export function LanguageToggle({ lang }: { lang: Lang }) {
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
          onClick={() => setLanguage(code)}
          aria-pressed={lang === code}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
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
