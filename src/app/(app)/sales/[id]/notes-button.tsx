"use client";

import { useRef } from "react";
import { Icon } from "@/components/panel";
import { buttonClasses } from "@/components/pill-button";

export type NoteRow = {
  label: string;
  text: string;
  // "emerald" for the free-sale reason, "amber" for the discount reason.
  tone: "emerald" | "amber";
  testId: string;
};

const TONES = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-950",
  amber: "border-amber-200 bg-amber-50 text-amber-950",
} as const;

// A "Reasons" button in the toolbar. The reasons given for a discount or for free items open in a small window on
// top of the page, like the change history, so they never push the receipt down (and are never printed).
export function NotesButton({ label, closeLabel, rows }: { label: string; closeLabel: string; rows: NoteRow[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className={buttonClasses("ghost")} data-testid="notes-button">
        <Icon name="file" className="size-3.5" />
        {label}
        <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold leading-4 text-white">{rows.length}</span>
      </button>
      <dialog
        ref={dialog}
        aria-label={label}
        data-testid="notes-dialog"
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
        className="m-auto w-[min(32rem,92vw)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/40 print:hidden"
      >
        <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-4 py-3">
          <span className="grid size-8 place-items-center rounded-lg bg-amber-100 text-amber-700">
            <Icon name="file" className="size-[18px]" />
          </span>
          <h2 className="min-w-0 flex-1 text-sm font-bold">{label}</h2>
          <button type="button" aria-label={closeLabel} onClick={() => dialog.current?.close()} className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-white">
            <Icon name="close" />
          </button>
        </div>
        <ul className="max-h-[60vh] space-y-3 overflow-auto p-4">
          {rows.map((row) => (
            <li key={row.testId} data-testid={row.testId} className={`rounded-xl border p-3 text-sm ${TONES[row.tone]}`}>
              <p className="font-semibold">{row.label}</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{row.text}</p>
            </li>
          ))}
        </ul>
        <div className="flex justify-end border-t border-slate-100 px-4 py-3">
          <button type="button" onClick={() => dialog.current?.close()} className={buttonClasses("neutral")}>
            {closeLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
