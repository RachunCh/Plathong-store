"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";

// Only the fields the menu renders are sent to the browser.
export type NavGroup = { id: string; label: string; labelEn: string };

export type NavItem = {
  href: string;
  // The section it sits in; null for the entries shown on their own at the top.
  group: string | null;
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
  "/sales": "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  "/reports/sales": "M4 20V10M10 20V4M16 20v-8M22 20H2",
  "/reports/manufacturer": "M3 21h18M5 21V10l5 3V10l5 3V5h4v16M9 17h.01M13 17h.01",
  "/reports/products": "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6M20 16v-9",
  "/reports/profit": "M3 17l6-6 4 4 8-8M15 7h6v6",
  "/settings": "M3 10l1-5h16l1 5M3 10a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 4 0 2.5 2.5 0 0 0 4 0 2.5 2.5 0 0 0 5 0M5 10v10h14V10M10 20v-5h4v5",
  "/roles": "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  "/pos": "M3 5h18v11H3zM8 20h8M12 16v4",
  "/products": "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  "/sets": "M12 3l9 4.5-9 4.5-9-4.5L12 3zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5",
  "/stock/receive": "M12 3v10M8 9l4 4 4-4M4 15v4h16v-4",
  "/categories": "M4 4h7l9 9-7 7-9-9zM8.5 8.5h.01",
  "/pack-names": "M3 8l9-5 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M7.5 5.5l9 5",
  "/customers": "M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 19v-1a3 3 0 0 0-2-2.8M16 5.3a3 3 0 0 1 0 5.4",
  "/customer-groups": "M12 3l8 4v5c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V7l8-4zM9 12l2 2 4-4",
  "/tax-rates": "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  "/users": "M12 3l8 4v5c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V7l8-4zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8.5 16c.6-1.5 2-2.3 3.5-2.3s2.9.8 3.5 2.3",
  "/audit": "M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6",
};

// One icon per section.
const GROUP_ICONS: Record<string, string> = {
  reports: "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6M20 16v-9",
  products: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  customers: "M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 19v-1a3 3 0 0 0-2-2.8M16 5.3a3 3 0 0 1 0 5.4",
  system: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
};

const STORAGE_KEY = "plathong.menu.closed";

// The folded sections are kept in the browser (localStorage), read as a store so the first draw matches the server.
const closedListeners = new Set<() => void>();
const subscribeClosed = (listener: () => void) => {
  closedListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    closedListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};
const readClosed = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "[]";
  } catch {
    return "[]";
  }
};
const writeClosed = (ids: string[]) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Not saved; it still works for this visit.
  }
  closedListeners.forEach((listener) => listener());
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

// A section header: its icon, name and a chevron. A folded section shows the sum of its badges.
function GroupHeader({ group, open, badge, onToggle }: { group: NavGroup; open: boolean; badge: number; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={`menu-${group.id}`}
      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-slate-400 transition hover:bg-white/5 hover:text-slate-200"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0" aria-hidden="true">
        <path d={GROUP_ICONS[group.id] ?? GROUP_ICONS.system} />
      </svg>
      <span className="min-w-0 flex-1 leading-snug">
        {group.label} <span className="font-medium normal-case opacity-70">({group.labelEn})</span>
      </span>
      {!open && badge > 0 ? (
        <span className="min-w-5 shrink-0 rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-white">{badge > 99 ? "99+" : badge}</span>
      ) : null}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true">
        <path d="m9 6 6 6-6 6" />
      </svg>
    </button>
  );
}

export function NavLinks({
  items,
  groups,
  onNavigate,
}: {
  items: NavItem[];
  groups: NavGroup[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const isActive = (item: NavItem) => pathname === item.href || pathname.startsWith(`${item.href}/`);

  // Every section starts open; the ones a person folds stay folded (remembered in this browser). The
  // section of the page being shown is open when the page opens, so the current page is never hidden.
  const closedRaw = useSyncExternalStore(subscribeClosed, readClosed, () => "[]");
  const closed = useMemo<string[]>(() => {
    try {
      const saved = JSON.parse(closedRaw);
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  }, [closedRaw]);
  const activeGroup = items.find(isActive)?.group ?? null;
  // The current page's section can be folded for as long as you stay on this page.
  const [foldedHere, setFoldedHere] = useState<{ id: string; path: string } | null>(null);
  const isOpen = (id: string) => (id === activeGroup ? !(foldedHere?.id === id && foldedHere.path === pathname) : !closed.includes(id));
  const toggle = (id: string) => {
    const open = isOpen(id);
    if (id === activeGroup) setFoldedHere(open ? { id, path: pathname } : null);
    else writeClosed(open ? [...closed, id] : closed.filter((value) => value !== id));
  };

  function renderItem(item: NavItem, nested: boolean) {
    const base = `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${nested ? "ml-3" : ""}`;
    const content = (
      <>
        <NavIcon href={item.href} />
        <span className="min-w-0 flex-1 leading-snug">
          {item.label}{" "}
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
        <span key={item.href} aria-disabled="true" className={`${base} cursor-not-allowed text-slate-500`}>
          {content}
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">Soon</span>
        </span>
      );
    }

    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onNavigate}
        aria-current={isActive(item) ? "page" : undefined}
        className={`${base} transition ${
          isActive(item)
            ? "bg-accent font-semibold text-white shadow-md shadow-indigo-950/40"
            : "text-slate-200 hover:bg-white/10"
        }`}
      >
        {content}
      </Link>
    );
  }

  const top = items.filter((item) => item.group === null);
  return (
    <nav aria-label="Main" className="space-y-1">
      {top.map((item) => renderItem(item, false))}
      {groups.map((group) => {
        const members = items.filter((item) => item.group === group.id);
        if (members.length === 0) return null;
        // A section with a single entry would only add a click: show the entry itself.
        if (members.length === 1) return renderItem(members[0], false);
        const open = isOpen(group.id);
        return (
          <div key={group.id} className="space-y-1 pt-2">
            <GroupHeader group={group} open={open} badge={members.reduce((sum, item) => sum + (item.badge ?? 0), 0)} onToggle={() => toggle(group.id)} />
            {open ? (
              <div id={`menu-${group.id}`} className="space-y-1 border-l border-white/10 pl-1">
                {members.map((item) => renderItem(item, true))}
              </div>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
