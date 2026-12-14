"use client";

import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { Brand } from "@/components/brand";
import { InfoTip } from "@/components/info-tip";
import { LanguageToggle } from "@/components/language-toggle";
import { type NavGroup, type NavItem, NavLinks } from "@/components/nav-links";
import type { Lang } from "@/lib/language";
import { setPreferredLanguage } from "@/server/auth/profile-actions";

type AppShellProps = {
  items: NavItem[];
  groups: NavGroup[];
  lang: Lang;
  displayName: string;
  roleLabel: string;
  menuLabel: string;
  // Server-rendered pieces (logout form, status line) shown at the bottom.
  sidebarFooter: React.ReactNode;
  children: React.ReactNode;
};

// Dark sidebar + light top bar. On small screens the sidebar is a drawer.
export function AppShell({
  items,
  groups,
  lang,
  displayName,
  roleLabel,
  menuLabel,
  sidebarFooter,
  children,
}: AppShellProps) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const pathname = usePathname();
  const current = items.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );

  return (
    <div className="min-h-screen bg-surface md:flex">
      {open ? (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-slate-900/50 md:hidden print:hidden"
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex print:hidden w-72 flex-col bg-ink text-white transition-transform md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:translate-x-0 ${
          open ? "translate-x-0" : "invisible -translate-x-full md:visible"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 p-4">
          <Brand variant="dark" subtitle="Back-office" />
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 md:hidden"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-5" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            {menuLabel}
          </p>
          <NavLinks items={items} groups={groups} onNavigate={() => setOpen(false)} />
        </div>

        <div className="space-y-3 border-t border-slate-800 p-4">
          {sidebarFooter}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex print:hidden items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur md:px-8">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
            className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-700 hover:bg-slate-50 md:hidden"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-5" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-slate-500">
              Plathong Asian Food
              {current ? (
                <>
                  {" / "}
                  <span className="font-semibold text-accent">
                    {current.labelEn}
                  </span>
                </>
              ) : null}
            </p>
            {current ? (
              <div className="flex items-center gap-2">
                <h1 className="truncate text-lg font-bold leading-tight sm:text-xl">
                  {current.label}{" "}
                  <span className="hidden font-semibold text-slate-500 sm:inline">
                    ({current.labelEn})
                  </span>
                </h1>
                {current.info ? (
                  <InfoTip
                    text={current.info.text}
                    textEn={current.info.textEn}
                  />
                ) : null}
              </div>
            ) : null}
          </div>

          <p className="hidden items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs lg:inline-flex">
            <span className="size-2 rounded-full bg-accent" />
            <span className="font-semibold">{displayName}</span>
            <span className="text-slate-500">{roleLabel}</span>
          </p>

          <LanguageToggle
            lang={lang}
            disabled={pending}
            onChange={(code) =>
              startTransition(() => setPreferredLanguage(code))
            }
          />
        </header>

        <main className="min-w-0 flex-1 p-4 md:p-8 print:p-0">{children}</main>
      </div>
    </div>
  );
}
