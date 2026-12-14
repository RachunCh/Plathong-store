import type { ReactNode } from "react";

// Small line icons (24px grid, drawn like the menu icons) and the framed panel that groups
// the functions of a screen (the register, the product form).
const ICONS = {
  scan: <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 8v8M12 8v8M16 8v8" />,
  cart: (
    <>
      <path d="M3 4h2l2.3 10.4a1 1 0 0 0 1 .8h8.4a1 1 0 0 0 1-.8L19.5 8H6" />
      <circle cx="9" cy="19" r="1.3" />
      <circle cx="17" cy="19" r="1.3" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-3.7 3.6-6 8-6s8 2.3 8 6" />
    </>
  ),
  store: <path d="m4 9 1-5h14l1 5M4 9v11h16V9M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 6 0 2.5 2.5 0 0 0 5 0M10 20v-5h4v5" />,
  truck: (
    <>
      <path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" />
      <circle cx="7" cy="18" r="1.6" />
      <circle cx="17" cy="18" r="1.6" />
    </>
  ),
  tag: <path d="M3 12V4h8l10 10-8 8L3 12ZM7.5 7.5h.01" />,
  ban: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m6 6 12 12" />
    </>
  ),
  yen: <path d="m7 4 5 7 5-7M12 11v9M8 14h8M8 17h8" />,
  percent: (
    <>
      <path d="M18 6 6 18" />
      <circle cx="7.5" cy="7.5" r="1.5" />
      <circle cx="16.5" cy="16.5" r="1.5" />
    </>
  ),
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6M9 12h6" />,
  wallet: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18M7 15h3" />
    </>
  ),
  cash: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  bank: <path d="m3 10 9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" />,
  box: <path d="m3 8 9-5 9 5v8l-9 5-9-5V8ZM3 8l9 5 9-5M12 13v9" />,
  pin: (
    <>
      <path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  printer: <path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  file: <path d="M14 3H6v18h12V7l-4-4ZM14 3v4h4M9 12h6M9 16h6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m21 16-5-5-8 8" />
    </>
  ),
  layers: <path d="m12 3 9 5-9 5-9-5 9-5ZM3 13l9 5 9-5M3 17.5l9 5 9-5" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.4 2.9-5.5 6.5-5.5s6.5 2.1 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2.2.6 3.5 2.4 3.5 5.2" />
    </>
  ),
  scale: <path d="M12 4v16M6 20h12M5 7h14M5 7l-3 7a3 3 0 0 0 6 0L5 7ZM19 7l-3 7a3 3 0 0 0 6 0l-3-7Z" />,
  gift: <path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2 0-4-.5-4-2.2S9.5 3 12 7c2.5-4 4-3 4-.2S14 7 12 7Z" />,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className = "size-4" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

const TONES = {
  indigo: { header: "bg-indigo-50 border-indigo-100", icon: "bg-indigo-100 text-indigo-700", frame: "border-indigo-200" },
  sky: { header: "bg-sky-50 border-sky-100", icon: "bg-sky-100 text-sky-700", frame: "border-sky-200" },
  amber: { header: "bg-amber-50 border-amber-100", icon: "bg-amber-100 text-amber-700", frame: "border-amber-200" },
  emerald: { header: "bg-emerald-50 border-emerald-100", icon: "bg-emerald-100 text-emerald-700", frame: "border-emerald-200" },
  slate: { header: "bg-slate-50 border-slate-200", icon: "bg-slate-200 text-slate-700", frame: "border-slate-300" },
} as const;

export type Tone = keyof typeof TONES;

// One group of functions: a framed card whose coloured header carries the icon and the title.
export function Panel({
  icon,
  title,
  tone = "indigo",
  badge,
  label,
  testId,
  children,
  className = "",
}: {
  icon: IconName;
  title: string;
  tone?: Tone;
  badge?: ReactNode;
  label?: string;
  testId?: string;
  children: ReactNode;
  className?: string;
}) {
  const colours = TONES[tone];
  return (
    <section aria-label={label} data-testid={testId} className={`rounded-2xl border-2 bg-white shadow-sm ${colours.frame} ${className}`}>
      <div className={`flex items-center gap-2.5 rounded-t-[0.875rem] border-b px-4 py-2.5 ${colours.header}`}>
        <span className={`grid size-8 place-items-center rounded-lg ${colours.icon}`}>
          <Icon name={icon} className="size-[18px]" />
        </span>
        <h2 className="min-w-0 flex-1 text-sm font-bold text-ink">{title}</h2>
        {badge}
      </div>
      {children}
    </section>
  );
}

// A smaller bordered group inside a panel (delivery details, fees).
export function SubGroup({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
        <Icon name={icon} />
        {title}
      </p>
      {children}
    </div>
  );
}
