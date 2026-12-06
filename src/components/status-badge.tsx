// Active / inactive status with an icon: a green check for active, a grey pause
// for inactive. Shared by lists (badge) and forms (see StatusToggle).
export function StatusIcon({
  active,
  className = "size-4",
}: {
  active: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d={active ? "m8.5 12.5 2.5 2.5 4.5-5" : "M10 15V9M14 15V9"} />
    </svg>
  );
}

export function StatusBadge({
  active,
  labels,
}: {
  active: boolean;
  labels: { active: string; inactive: string };
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        active
          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
          : "bg-slate-100 text-slate-500 ring-slate-200"
      }`}
    >
      <StatusIcon active={active} />
      {active ? labels.active : labels.inactive}
    </span>
  );
}
