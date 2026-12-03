"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Only the fields the menu renders are sent to the browser.
export type NavItem = {
  href: string;
  label: string;
  labelEn: string;
  available: boolean;
};

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible"
    >
      {items.map((item) => {
        const base =
          "flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm md:w-full";

        if (!item.available) {
          return (
            <span
              key={item.href}
              aria-disabled="true"
              className={`${base} cursor-not-allowed text-slate-400`}
            >
              <span className="whitespace-nowrap">
                {item.label}
                <span className="block text-xs">{item.labelEn}</span>
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                Soon
              </span>
            </span>
          );
        }

        const isActive =
          pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={`${base} transition ${
              isActive
                ? "bg-ink font-semibold text-white"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <span className="whitespace-nowrap">
              {item.label}
              <span
                className={`block text-xs font-normal ${
                  isActive ? "text-slate-300" : "text-slate-500"
                }`}
              >
                {item.labelEn}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
