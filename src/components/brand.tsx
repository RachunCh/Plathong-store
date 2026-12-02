type BrandProps = {
  subtitle?: string;
};

// Square "魚" (fish) mark plus the store name, used in page headers.
export function Brand({ subtitle }: BrandProps) {
  return (
    <div className="flex items-center gap-3">
      <div
        aria-hidden="true"
        className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-ink text-xl font-bold text-indigo-300 shadow-sm"
      >
        魚
      </div>
      <div className="min-w-0">
        <p className="truncate text-lg font-bold leading-tight text-ink">
          Plathong Asian Food
        </p>
        {subtitle ? (
          <p className="text-sm leading-snug text-slate-500">{subtitle}</p>
        ) : null}
      </div>
    </div>
  );
}
