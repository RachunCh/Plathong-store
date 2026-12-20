"use client";

import { useFormStatus } from "react-dom";
import { useId, useRef, useState } from "react";
import { CameraScanButton } from "@/components/camera-scanner";
import type { Lang } from "@/lib/language";
import { InfoTip } from "@/components/info-tip";
import { StatusIcon } from "@/components/status-badge";
import {
  type ButtonVariant,
  buttonClasses,
} from "@/components/pill-button";
import type { FormState } from "@/server/action-state";

type TextFieldProps = Omit<React.ComponentProps<"input">, "id" | "name"> & {
  name: string;
  label: string;
  error?: string;
  hint?: string;
  // Longer help text, shown in an info icon beside the label.
  info?: string;
  // Short text shown inside the left edge of the field, e.g. "¥".
  prefix?: string;
  // Adds a camera button that fills the field with the barcode or QR code it reads (in this language).
  scanLang?: Lang;
};

export function TextField({ name, label, error, hint, info, prefix, className, scanLang, ref, ...input }: TextFieldProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  // The field is uncontrolled, so the value is set the way typing would: through the browser's own setter, then an
  // input event, so anything listening to the field sees it.
  async function fill(code: string): Promise<boolean> {
    const element = inputRef.current;
    if (!element || code.trim() === "") return false;
    const value = element.maxLength > 0 ? code.trim().slice(0, element.maxLength) : code.trim();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="block text-sm font-semibold">
          {label}
        </label>
        {info ? <InfoTip text={info} /> : null}
      </div>
      <div className="relative mt-1 flex items-center gap-2">
        {prefix ? (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">
            {prefix}
          </span>
        ) : null}
        <input
          {...input}
          // Both the caller's ref and ours point at the input.
          ref={(element) => {
            inputRef.current = element;
            if (typeof ref === "function") ref(element);
            else if (ref) ref.current = element;
          }}
          id={id}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`h-10 w-full min-w-0 rounded-xl border bg-white outline-none transition read-only:bg-slate-100 read-only:text-slate-500 focus:ring-4 ${
            prefix ? "pl-7 pr-3" : "px-3"
          } ${
            error
              ? "border-red-400 focus:border-red-500 focus:ring-red-500/15"
              : "border-line focus:border-accent focus:ring-accent/15"
          }`}
        />
        {scanLang && !input.readOnly && !input.disabled ? <CameraScanButton lang={scanLang} onCode={fill} single /> : null}
      </div>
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

export function SelectField({
  name,
  label,
  options,
  defaultValue,
  error,
  info,
  required,
  className,
}: {
  name: string;
  label: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  error?: string;
  info?: string;
  required?: boolean;
  className?: string;
}) {
  const id = useId();

  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="block text-sm font-semibold">
          {label}
        </label>
        {info ? <InfoTip text={info} /> : null}
      </div>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue}
        required={required}
        aria-invalid={error ? true : undefined}
        className={`mt-1 h-10 w-full rounded-xl border bg-white px-3 outline-none transition focus:ring-4 ${
          error
            ? "border-red-400 focus:border-red-500 focus:ring-red-500/15"
            : "border-line focus:border-accent focus:ring-accent/15"
        }`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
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

// Active / inactive switch. Sends `name=on` when active and `name=off` otherwise.
// The state lives in React and is sent from a hidden field: a real checkbox would
// be reset by the browser after every save (even a failed one) while the switch
// on screen kept its old look, so the screen and the saved value could disagree.
export function StatusToggle({
  name,
  labels,
  info,
  defaultChecked,
  onChange,
}: {
  name: string;
  labels: { active: string; inactive: string };
  info?: string;
  defaultChecked: boolean;
  // Lets a form react to the switch (for example to change a label).
  onChange?: (active: boolean) => void;
}) {
  const [active, setActive] = useState(defaultChecked);

  return (
    <div className="flex items-center gap-2">
      {/* Re-created when the state changes, so a form reset keeps the current value. */}
      <input key={String(active)} type="hidden" name={name} value={active ? "on" : "off"} />
      <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label={active ? labels.active : labels.inactive}
        onClick={() => {
          onChange?.(!active);
          setActive(!active);
        }}
        className="group inline-flex cursor-pointer items-center gap-3 rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
      >
        <span
          aria-hidden="true"
          className={`relative h-7 w-14 shrink-0 rounded-full transition-colors ${
            active ? "bg-emerald-500" : "bg-slate-300"
          }`}
        >
          <span
            className={`absolute top-0.5 grid size-6 place-items-center rounded-full bg-white shadow transition-all ${
              active ? "left-[1.875rem] text-emerald-600" : "left-0.5 text-slate-400"
            }`}
          >
            <StatusIcon active={active} className="size-4" />
          </span>
        </span>
        <span
          className={`pr-1 text-sm font-semibold ${active ? "text-emerald-700" : "text-slate-500"}`}
        >
          {active ? labels.active : labels.inactive}
        </span>
      </button>
      {info ? <InfoTip text={info} /> : null}
    </div>
  );
}

// Must be rendered inside the <form> it submits.
export function SubmitButton({
  children,
  pendingLabel,
  variant = "primary",
  disabled,
  className = "",
}: {
  children: React.ReactNode;
  pendingLabel: string;
  variant?: ButtonVariant;
  disabled?: boolean;
  className?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className={buttonClasses(variant, className)}
    >
      {pending ? pendingLabel : children}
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
