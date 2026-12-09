"use client";

import { buttonClasses } from "@/components/pill-button";

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClasses("primary")}>
      {label}
    </button>
  );
}
