import Image from "next/image";

type BrandProps = {
  subtitle?: string;
  // "dark" is for use on the navy app header.
  variant?: "light" | "dark";
};

// Store logo (on a white tile so it stays readable on any background) plus
// the store name, used in page headers.
export function Brand({ subtitle, variant = "light" }: BrandProps) {
  const isDark = variant === "dark";

  return (
    <div className="flex items-center gap-3">
      <div className="flex h-11 shrink-0 items-center rounded-xl border border-slate-200 bg-white px-2 shadow-sm">
        <Image
          src="/logo.png"
          alt=""
          width={110}
          height={32}
          priority
          className="h-6 w-auto"
        />
      </div>
      <div className="min-w-0">
        <p
          className={`text-base font-bold leading-tight ${
            isDark ? "text-white" : "text-ink"
          }`}
        >
          Plathong Asian Food
        </p>
        {subtitle ? (
          <p
            className={`text-sm leading-snug ${
              isDark ? "text-slate-400" : "text-slate-500"
            }`}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
    </div>
  );
}
