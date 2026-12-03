"use client";

import { useFormStatus } from "react-dom";
import { useId } from "react";
import { InfoTip } from "@/components/info-tip";
import type { FormState } from "@/server/action-state";

type TextFieldProps = Omit<React.ComponentProps<"input">, "id" | "name"> & {
  name: string;
  label: string;
  error?: string;
  hint?: string;
  // Longer help text, shown in an info icon beside the label.
  info?: string;
};

export function TextField({ name, label, error, hint, info, className, ...input }: TextFieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="block text-sm font-semibold">
          {label}
        </label>
        {info ? <InfoTip text={info} /> : null}
      </div>
      <input
        {...input}
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`mt-1 h-11 w-full rounded-xl border bg-white px-3 outline-none transition read-only:bg-slate-100 read-only:text-slate-500 focus:ring-4 ${
          error
            ? "border-red-400 focus:border-red-500 focus:ring-red-500/15"
            : "border-line focus:border-accent focus:ring-accent/15"
        }`}
      />
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function CheckboxField({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="size-5 accent-accent"
      />
      {label}
    </label>
  );
}

const buttonStyles = {
  primary: "h-11 rounded-xl bg-ink px-4 text-sm font-bold text-white hover:bg-ink-soft",
  // Square icon-only button that turns red on hover (e.g. delete).
  "icon-danger":
    "size-11 rounded-xl border border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600",
} as const;

// Must be rendered inside the <form> it submits.
export function SubmitButton({
  children,
  pendingLabel,
  variant = "primary",
  disabled,
  className = "",
  ariaLabel,
}: {
  children: React.ReactNode;
  pendingLabel: string;
  variant?: keyof typeof buttonStyles;
  disabled?: boolean;
  className?: string;
  // Needed for icon-only buttons.
  ariaLabel?: string;
}) {
  const { pending } = useFormStatus();
  const isIcon = variant === "icon-danger";

  return (
    <button
      type="submit"
      disabled={pending || disabled}
      aria-label={isIcon ? (pending ? pendingLabel : ariaLabel) : undefined}
      title={isIcon ? ariaLabel : undefined}
      className={`inline-flex shrink-0 items-center justify-center transition disabled:cursor-not-allowed disabled:opacity-40 ${buttonStyles[variant]} ${className}`}
    >
      {isIcon ? (pending ? "…" : children) : pending ? pendingLabel : children}
    </button>
  );
}

// A message shown under a field is not repeated in the status line.
export function FormStatus({ state }: { state: FormState }) {
  const message =
    Object.keys(state.fieldErrors).length > 0 ? "" : state.message;

  return (
    <p
      role="status"
      aria-live="polite"
      className={`min-h-5 text-sm ${
        state.status === "error"
          ? "text-red-600"
          : state.status === "success"
            ? "text-emerald-700"
            : ""
      }`}
    >
      {message}
    </p>
  );
}
