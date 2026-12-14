// Pill-shaped button: a white round icon cap on the left, a glossy colored
// body, and bold white text. Use `pillClasses` + `PillContent` for every
// button so they all share one look.

export type PillVariant = "primary" | "success" | "danger" | "dark";
export type PillIconName = "plus" | "save" | "trash" | "login" | "logout";

const BODY: Record<PillVariant, string> = {
  primary: "bg-gradient-to-b from-indigo-500 to-indigo-700 ring-black/10",
  success: "bg-gradient-to-b from-emerald-500 to-emerald-700 ring-black/10",
  danger: "bg-gradient-to-b from-red-500 to-red-700 ring-black/10",
  dark: "bg-gradient-to-b from-slate-600 to-slate-900 ring-white/20",
};

const ICON_COLOR: Record<PillVariant, string> = {
  primary: "text-indigo-600",
  success: "text-emerald-600",
  danger: "text-red-600",
  dark: "text-slate-700",
};

const ICON_PATHS: Record<PillIconName, string> = {
  plus: "M12 5v14M5 12h14",
  save: "M5 12.5l4.5 4.5L19 7.5",
  trash:
    "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3",
  login: "M10 17l5-5-5-5M15 12H4M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4",
  logout: "M14 17l5-5-5-5M19 12H8M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4",
};

export function pillClasses(
  variant: PillVariant,
  options: { full?: boolean; compact?: boolean; extra?: string } = {},
) {
  const { full = false, compact = false, extra = "" } = options;
  return [
    "inline-flex h-11 shrink-0 items-center gap-2 rounded-full p-1 text-sm font-bold text-white ring-1",
    "shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_2px_5px_rgba(15,23,42,0.25)]",
    "transition hover:brightness-110 active:translate-y-px",
    "disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:brightness-100",
    compact ? "pr-1 sm:pr-5" : "pr-5",
    full ? "w-full" : "",
    BODY[variant],
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

// Compact rounded-rectangle button for forms (Add, Save, Delete): a soft
// top-to-bottom gradient, a thin inner highlight and a small shadow, with plain
// bold text. The colors keep their meaning: success = add, primary = save,
// danger = delete, search = search/filter. Log in / log out use the pill style
// above instead.
// "warning" (amber) is for hand-off steps such as shipping; "ghost" (white with a border) is for
// plain navigation that is not an action, such as going back to a list.
export type ButtonVariant = "primary" | "success" | "danger" | "neutral" | "search" | "warning" | "ghost";

const SOLID: Record<ButtonVariant, string> = {
  primary: "bg-gradient-to-b from-indigo-500 to-indigo-600",
  success: "bg-gradient-to-b from-emerald-500 to-emerald-600",
  danger: "bg-gradient-to-b from-red-500 to-red-600",
  neutral: "bg-gradient-to-b from-slate-500 to-slate-600",
  search: "bg-gradient-to-b from-sky-500 to-blue-600",
  warning: "bg-gradient-to-b from-amber-500 to-orange-600",
  ghost: "border border-slate-300 bg-white !text-slate-700 hover:bg-slate-50",
};

export function buttonClasses(variant: ButtonVariant, extra = "") {
  return [
    "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold text-white",
    "ring-1 ring-inset ring-white/15",
    "shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_2px_rgba(15,23,42,0.3)]",
    "transition hover:brightness-110 active:translate-y-px active:shadow-none",
    "disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:brightness-100",
    SOLID[variant],
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

export function PillContent({
  icon,
  variant,
  full = false,
  hideLabelOnMobile = false,
  children,
}: {
  icon: PillIconName;
  variant: PillVariant;
  full?: boolean;
  // Shows only the round icon on small screens.
  hideLabelOnMobile?: boolean;
  children: React.ReactNode;
}) {
  return (
    <>
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-full bg-white shadow-inner ${ICON_COLOR[variant]}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-5"
          aria-hidden="true"
        >
          <path d={ICON_PATHS[icon]} />
        </svg>
      </span>
      <span
        className={`${full ? "flex-1 text-center" : ""} ${
          hideLabelOnMobile ? "hidden sm:inline" : ""
        }`}
      >
        {children}
      </span>
    </>
  );
}
