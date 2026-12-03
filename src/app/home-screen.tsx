"use client";

import Link from "next/link";
import { Brand } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import { PillContent, pillClasses } from "@/components/pill-button";
import { useLanguage } from "@/lib/language";

// Thai or Japanese is the chosen language; English is always the second one.
const text = {
  th: {
    subtitle: "ระบบจัดการร้านค้า & POS (Retail & POS)",
    badge: "ระบบภายในสำหรับพนักงาน (Internal Staff Only)",
    title: "ระบบจัดการร้านค้า",
    titleEn: "Store Management System",
    body: "ระบบจัดการภายในสำหรับสินค้า สต็อก การขาย และการเรียกเก็บเงิน",
    bodyEn:
      "Internal system for managing products, stock, sales and billing.",
    login: "เข้าสู่ระบบ / Log in",
    status: "แอปพลิเคชันกำลังอยู่ระหว่างการพัฒนา (Under development)",
  },
  ja: {
    subtitle: "店舗管理・POSシステム (Retail & POS)",
    badge: "スタッフ専用の社内システム (Internal Staff Only)",
    title: "店舗管理システム",
    titleEn: "Store Management System",
    body: "商品・在庫・販売・請求を管理する社内システムです。",
    bodyEn:
      "Internal system for managing products, stock, sales and billing.",
    login: "ログイン / Log in",
    status: "開発中です (Under development)",
  },
} as const;

export function HomeScreen() {
  const lang = useLanguage();
  const t = text[lang];

  return (
    <div className="w-full max-w-md">
      <header className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-white/80 p-3 shadow-sm backdrop-blur">
        <Brand subtitle={t.subtitle} />
        <LanguageToggle lang={lang} />
      </header>

      <section className="overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-slate-200">
        <div className="bg-ink px-6 py-7 text-white">
          <p className="inline-flex items-center gap-2 rounded-full border border-slate-600 bg-ink-soft px-3 py-1 text-xs font-medium text-slate-200">
            <span className="size-2 rounded-full bg-success" />
            {t.badge}
          </p>
          <h1 className="mt-5 text-2xl font-bold leading-snug">{t.title}</h1>
          <p className="mt-1 text-sm text-slate-300">{t.titleEn}</p>
        </div>

        <div className="space-y-5 px-6 py-7">
          <p className="leading-7 text-slate-600">
            {t.body}
            <br />
            <span className="text-sm text-slate-500">{t.bodyEn}</span>
          </p>
          <Link href="/login" className={pillClasses("primary", { full: true })}>
            <PillContent icon="login" variant="primary" full>
              {t.login}
            </PillContent>
          </Link>
          <p className="border-t border-slate-200 pt-4 text-xs text-slate-500">
            {t.status}
          </p>
        </div>
      </section>
    </div>
  );
}
