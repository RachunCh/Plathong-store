"use client";

import { useRef } from "react";
import { Icon } from "@/components/panel";
import { buttonClasses } from "@/components/pill-button";

export type HistoryRow = {
  title: string;
  // "2026/12/14 15:01 · Somchai"
  when: string;
  // What the order totalled before this change, and after it.
  from: string;
  to: string;
};

// A "Change history" button in the toolbar. The history opens in a small window on top of the page, so it
// never pushes the receipt down (and is never printed).
export function HistoryButton({
  label,
  closeLabel,
  fromLabel,
  rows,
}: {
  label: string;
  closeLabel: string;
  fromLabel: string;
  rows: HistoryRow[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className={buttonClasses("ghost")}>
        <Icon name="clock" className="size-3.5" />
        {label}
        <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold leading-4 text-white">{rows.length}</span>
      </button>
      <dialog
        ref={dialog}
        aria-label={label}
        data-testid="revision-history"
        // Clicking the dimmed area around the window closes it.
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
        className="m-auto w-[min(32rem,92vw)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/40 print:hidden"
      >
        <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-4 py-3">
          <span className="grid size-8 place-items-center rounded-lg bg-amber-100 text-amber-700">
            <Icon name="clock" className="size-[18px]" />
          </span>
          <h2 className="min-w-0 flex-1 text-sm font-bold">{label}</h2>
          <button type="button" aria-label={closeLabel} onClick={() => dialog.current?.close()} className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-white">
            <Icon name="close" />
          </button>
        </div>
        <ol className="max-h-[60vh] divide-y divide-slate-100 overflow-auto">
          {rows.map((row) => (
            <li key={row.title} className="space-y-0.5 px-4 py-3 text-sm">
              <p className="font-semibold">{row.title}</p>
              <p className="text-xs text-slate-500">{row.when}</p>
              <p className="tabular-nums">
                <span className="text-slate-500">{fromLabel}:</span> {row.from} <span aria-hidden="true">→</span> <span className="font-semibold">{row.to}</span>
              </p>
            </li>
          ))}
        </ol>
        <div className="flex justify-end border-t border-slate-100 px-4 py-3">
          <button type="button" onClick={() => dialog.current?.close()} className={buttonClasses("neutral")}>
            {closeLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
