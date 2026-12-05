"use client";

import { Brand } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import type { Lang } from "@/lib/language";

export const authLabelClass = "block text-sm font-bold";
export const authInputClass =
  "mt-2 w-full rounded-2xl border border-line bg-white px-4 py-3.5 outline-none transition placeholder:text-slate-400 focus:border-accent focus:ring-4 focus:ring-accent/15";

// The card shared by the signed-out account screens (forgot / reset password).
export function AuthFrame({
  lang,
  title,
  subtitle,
  children,
}: {
  lang: Lang;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <main className="bg-seigaiha flex min-h-screen items-center justify-center px-4 py-8">
      <div className="mx-auto w-full max-w-md">
        <header className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-white/80 p-3 shadow-sm backdrop-blur">
          <Brand subtitle="Back-office" />
          <LanguageToggle lang={lang} />
        </header>
        <section className="overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-slate-200">
          <div className="bg-ink px-6 py-7 text-white">
            <h1 className="text-2xl font-bold leading-snug">{title}</h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-300">{subtitle}</p>
          </div>
          <div className="space-y-5 px-6 py-7">{children}</div>
        </section>
      </div>
    </main>
  );
}
