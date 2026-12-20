"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Lang } from "@/lib/language";
import { CameraScanButton } from "./camera-scanner";

// Search box with a suggestion popup that updates as the user types. Results
// come from `endpoint` (a server route that checks permissions and returns only
// what the popup shows). Mouse, touch and keyboard (arrows, Enter, Esc) all work.
export function SearchCombobox<T extends { id: string }>({
  endpoint,
  name,
  label,
  placeholder,
  defaultValue = "",
  emptyText,
  loadingText,
  renderItem,
  onSelect,
  onEnter,
  clearOnSelect = false,
  autoFocus = false,
  hideLabel = false,
  scanLang,
}: {
  endpoint: string;
  // When set, Enter without a highlighted suggestion submits the surrounding form.
  name?: string;
  label: string;
  placeholder: string;
  defaultValue?: string;
  emptyText: string;
  loadingText: string;
  renderItem: (item: T, query: string) => ReactNode;
  onSelect: (item: T) => void;
  // Called when Enter is pressed with no suggestion highlighted, with the suggestions
  // for exactly what was typed (fetched right away, without the usual pause: a barcode
  // scanner types the code and presses Enter within milliseconds). Return true when the
  // text was used; otherwise it is put back in the box.
  onEnter?: (query: string, items: T[]) => boolean | void;
  // Empty the box after a suggestion is chosen, ready for the next search.
  clearOnSelect?: boolean;
  autoFocus?: boolean;
  // Keep the label for screen readers only (the surrounding panel already shows it as a title).
  hideLabel?: boolean;
  // Adds a button that opens the camera scanner (phones and tablets), in this language. Every code it reads is
  // put through the same lookup as a typed code followed by Enter, so it needs `onEnter`.
  scanLang?: Lang;
}) {
  const listId = useId();
  const [query, setQuery] = useState(defaultValue);
  const [items, setItems] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tapping outside closes the popup.
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  // Counts every edit, so a lookup that finishes later can tell whether the person has
  // typed (or scanned) something new since.
  const editsRef = useRef(0);

  function search(value: string) {
    editsRef.current += 1;
    setQuery(value);
    setActive(-1);
    if (timerRef.current) clearTimeout(timerRef.current);
    abortRef.current?.abort();

    const trimmed = value.trim();
    if (!trimmed) {
      setItems([]);
      setLoading(false);
      setOpen(false);
      return;
    }

    setOpen(true);
    setLoading(true);
    // A short pause so a fast typist doesn't send a request per key.
    timerRef.current = setTimeout(async () => {
      const found = await load(trimmed);
      if (found === null) return;
      setItems(found);
      setLoading(false);
    }, 200);
  }

  async function fetchItems(trimmed: string, signal?: AbortSignal): Promise<T[]> {
    const response = await fetch(`${endpoint}?q=${encodeURIComponent(trimmed)}`, {
      signal,
      headers: { accept: "application/json" },
    });
    const data = response.ok ? await response.json() : [];
    return Array.isArray(data) ? data : [];
  }

  // The suggestions for what is being typed. Null means a newer request replaced this one.
  async function load(trimmed: string): Promise<T[] | null> {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      return await fetchItems(trimmed, controller.signal);
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return null;
      return [];
    }
  }

  function reset() {
    setQuery("");
    setItems([]);
    setOpen(false);
    setLoading(false);
    setActive(-1);
  }

  function choose(item: T) {
    setOpen(false);
    setActive(-1);
    if (clearOnSelect) reset();
    onSelect(item);
  }

  // The box is emptied at once, so the next scan always starts from an empty box however
  // slowly the lookup answers. The lookup is its own request: typing the next code must not
  // cancel it. If `onEnter` doesn't take the text (nothing found, or several matches) and
  // nothing new was typed meanwhile, the text comes back with its suggestions so it can be
  // corrected or chosen from.
  async function enter(code?: string): Promise<boolean> {
    const trimmed = (code ?? query).trim();
    if (timerRef.current) clearTimeout(timerRef.current);
    abortRef.current?.abort();
    reset();
    const edits = editsRef.current;
    let found: T[];
    try {
      found = await fetchItems(trimmed);
    } catch {
      found = [];
    }
    if (onEnter?.(trimmed, found) === true) return true;
    if (editsRef.current === edits) {
      setQuery(trimmed);
      setItems(found);
      setOpen(true);
    }
    return false;
  }

  // A code from the camera: looked up like a scanner gun's code. Whether the screen used it goes back to the scanner.
  const scanned = async (code: string) => (code.trim() === "" ? false : enter(code.trim().slice(0, 100)));

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      if (items.length === 0) return;
      event.preventDefault();
      setOpen(true);
      setActive((index) => (index + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      if (items.length === 0) return;
      event.preventDefault();
      setOpen(true);
      setActive((index) => (index <= 0 ? items.length - 1 : index - 1));
    } else if (event.key === "Enter") {
      if (open && active >= 0 && items[active]) {
        event.preventDefault();
        choose(items[active]);
      } else if (onEnter && query.trim() !== "") {
        event.preventDefault();
        void enter();
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  const showPopup = open && query.trim() !== "";

  return (
    <div ref={wrapperRef} className="relative">
      <label htmlFor={`${listId}-input`} className={hideLabel ? "sr-only" : "block text-sm font-semibold"}>
        {label}
      </label>
      <div className="mt-1 flex items-center gap-2">
        <input
          id={`${listId}-input`}
          name={name}
          type="search"
          role="combobox"
          aria-expanded={showPopup}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          value={query}
          placeholder={placeholder}
          maxLength={100}
          onChange={(event) => search(event.target.value)}
          onFocus={() => {
            if (query.trim() && items.length > 0) setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-white px-3 outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
        />
        {scanLang && onEnter ? <CameraScanButton lang={scanLang} onCode={scanned} /> : null}
      </div>

      {showPopup ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-96 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
        >
          {loading && items.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500">{loadingText}</li>
          ) : items.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500">{emptyText}</li>
          ) : (
            items.map((item, index) => (
              <li
                key={item.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                // mousedown keeps the input focused so the click isn't lost.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(item)}
                onMouseEnter={() => setActive(index)}
                className={`cursor-pointer rounded-lg px-3 py-2 ${
                  index === active ? "bg-accent-soft" : ""
                }`}
              >
                {renderItem(item, query.trim())}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

// Wraps the typed text in <mark> inside `value` (case-insensitive).
export function Highlight({ value, query }: { value: string; query: string }) {
  if (!query) return <>{value}</>;
  const start = value.toLowerCase().indexOf(query.toLowerCase());
  if (start < 0) return <>{value}</>;
  return (
    <>
      {value.slice(0, start)}
      <mark className="rounded bg-yellow-200 px-0.5 text-inherit">
        {value.slice(start, start + query.length)}
      </mark>
      {value.slice(start + query.length)}
    </>
  );
}
