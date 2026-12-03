"use client";

import { useEffect, useId, useRef, useState } from "react";

// Small "i" icon that shows help text on hover, keyboard focus, or tap.
// The user's language goes in `text`; English is always the second line.
export function InfoTip({
  text,
  textEn,
  className = "",
}: {
  text: string;
  textEn?: string;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLSpanElement>(null);

  // Tapping anywhere else closes it (touch screens have no hover or blur).
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <span
      ref={wrapperRef}
      className={`relative inline-flex ${className}`}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label="Info"
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="inline-flex size-5 items-center justify-center rounded-full border border-slate-300 bg-white text-[11px] font-bold leading-none text-slate-500 transition hover:border-accent hover:text-accent focus-visible:border-accent focus-visible:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
      >
        i
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          className="fixed inset-x-4 top-20 z-50 rounded-xl bg-ink p-3 text-left text-xs font-normal leading-relaxed text-white shadow-xl sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-80"
        >
          <span className="block">{text}</span>
          {textEn ? (
            <span className="mt-1 block text-slate-300">{textEn}</span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
