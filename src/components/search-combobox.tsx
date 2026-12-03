"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";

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

  function search(value: string) {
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
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const response = await fetch(
          `${endpoint}?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal, headers: { accept: "application/json" } },
        );
        const data = response.ok ? await response.json() : [];
        setItems(Array.isArray(data) ? data : []);
        setLoading(false);
      } catch (error) {
        // An aborted request means a newer one replaced it.
        if ((error as { name?: string }).name === "AbortError") return;
        setItems([]);
        setLoading(false);
      }
    }, 200);
  }

  function choose(item: T) {
    setOpen(false);
    setActive(-1);
    onSelect(item);
  }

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
      <label htmlFor={`${listId}-input`} className="block text-sm font-semibold">
        {label}
      </label>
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
        value={query}
        placeholder={placeholder}
        maxLength={100}
        onChange={(event) => search(event.target.value)}
        onFocus={() => {
          if (query.trim() && items.length > 0) setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
      />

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
