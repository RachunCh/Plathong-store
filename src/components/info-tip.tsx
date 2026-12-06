"use client";

import { useEffect, useId, useRef, useState } from "react";

// Width of the bubble on wider screens (Tailwind w-80) and how much room below the
// icon it needs before it opens upward instead.
const BUBBLE_WIDTH = 320;
const BUBBLE_ROOM = 220;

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
  // Where the bubble goes on wider screens: shifted left so it stays inside the
  // window, and above the icon when there isn't room below it.
  const [place, setPlace] = useState({ shift: 0, above: false });
  const wrapperRef = useRef<HTMLSpanElement>(null);

  function show() {
    const wrapper = wrapperRef.current;
    if (wrapper && window.matchMedia("(min-width: 640px)").matches) {
      const margin = 16;
      const width = Math.min(BUBBLE_WIDTH, window.innerWidth - margin * 2);
      const rect = wrapper.getBoundingClientRect();
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
      setPlace({
        shift: left - rect.left,
        above:
          window.innerHeight - rect.bottom < BUBBLE_ROOM &&
          rect.top > window.innerHeight - rect.bottom,
      });
    }
    setOpen(true);
  }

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
        if (event.pointerType === "mouse") show();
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
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
        onFocus={show}
        onBlur={() => setOpen(false)}
        className="inline-flex size-5 items-center justify-center rounded-full border border-slate-300 bg-white text-[11px] font-bold leading-none text-slate-500 transition hover:border-accent hover:text-accent focus-visible:border-accent focus-visible:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
      >
        i
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          style={{ "--tip-shift": `${place.shift}px` } as React.CSSProperties}
          className={`fixed inset-x-4 top-20 z-50 rounded-xl bg-ink p-3 text-left text-xs font-normal leading-relaxed text-white shadow-xl sm:absolute sm:inset-x-auto sm:left-[var(--tip-shift)] sm:w-80 sm:max-w-[calc(100vw-2rem)] ${
            place.above ? "sm:bottom-full sm:top-auto sm:mb-2" : "sm:top-full sm:mt-2"
          }`}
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
