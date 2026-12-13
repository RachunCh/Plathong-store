"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Only the fields the menu renders are sent to the browser.
export type NavItem = {
  href: string;
  label: string;
  labelEn: string;
  available: boolean;
  // A count shown as a red badge (for example products that need refilling).
  badge?: number;
  // Help text for the info icon next to the page title.
  info?: { text: string; textEn: string };
};

const ICON_PATHS: Record<string, string> = {
  "/dashboard": "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  "/pos": "M3 5h18v11H3zM8 20h8M12 16v4",
  "/products": "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  "/categories": "M4 4h7l9 9-7 7-9-9zM8.5 8.5h.01",
  "/pack-names": "M3 8l9-5 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M7.5 5.5l9 5",
  "/customers": "M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 19v-1a3 3 0 0 0-2-2.8M16 5.3a3 3 0 0 1 0 5.4",
  "/customer-groups": "M12 3l8 4v5c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V7l8-4zM9 12l2 2 4-4",
  "/tax-rates": "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  "/users": "M12 3l8 4v5c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V7l8-4zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8.5 16c.6-1.5 2-2.3 3.5-2.3s2.9.8 3.5 2.3",
  "/audit": "M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6",
};

function NavIcon({ href }: { href: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5 shrink-0"
      aria-hidden="true"
    >
      <path d={ICON_PATHS[href] ?? ICON_PATHS["/dashboard"]} />
    </svg>
  );
}

export function NavLinks({
  items,
  onNavigate,
}: {
  items: NavItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav aria-label="Main" className="space-y-1">
      {items.map((item, index) => {
        const base = "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm";
        const content = (
          <>
            <NavIcon href={item.href} />
            <span className="min-w-0 flex-1 leading-snug">
              {index + 1}. {item.label}{" "}
              <span className="opacity-70">({item.labelEn})</span>
            </span>
            {item.badge ? (
              <span
                aria-label={`${item.badge} need attention`}
                className="min-w-5 shrink-0 rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-white"
              >
                {item.badge > 99 ? "99+" : item.badge}
              </span>
            ) : null}
          </>
        );

        if (!item.available) {
          return (
            <span
              key={item.href}
              aria-disabled="true"
              className={`${base} cursor-not-allowed text-slate-500`}
            >
              {content}
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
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
            onClick={onNavigate}
            aria-current={isActive ? "page" : undefined}
            className={`${base} transition ${
              isActive
                ? "bg-accent font-semibold text-white shadow-md shadow-indigo-950/40"
                : "text-slate-200 hover:bg-white/10"
            }`}
          >
            {content}
          </Link>
        );
      })}
    </nav>
  );
}
