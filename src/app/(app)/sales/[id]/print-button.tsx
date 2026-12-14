"use client";

import { Icon } from "@/components/panel";
import { buttonClasses } from "@/components/pill-button";

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClasses("primary")}>
      <Icon name="printer" className="size-3.5" />
      {label}
    </button>
  );
}
