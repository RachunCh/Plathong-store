"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { RowChunk } from "@/server/row-chunk";

type Labels = { loading: string; retry: string };

// The rows of a table body. The first page arrives as `children` (rendered on the
// server); the next pages are fetched with `loadMore` as the person scrolls near the
// bottom. Put it inside <tbody>. Create it with a fresh `key` whenever the first page
// is rendered again so stale rows are never kept.
export function InfiniteRows({
  children,
  initialIds,
  hasMore,
  loadMore,
  colSpan,
  labels,
}: {
  children: ReactNode;
  initialIds: string[];
  hasMore: boolean;
  loadMore: (page: number) => Promise<RowChunk>;
  colSpan: number;
  labels: Labels;
}) {
  const [items, setItems] = useState<RowChunk["items"]>([]);
  const [more, setMore] = useState(hasMore);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const sentinel = useRef<HTMLTableRowElement>(null);
  const nextPage = useRef(2);
  const busy = useRef(false);
  const seen = useRef(new Set(initialIds));

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus("loading");
    try {
      const chunk = await loadMore(nextPage.current);
      // Rows added or removed meanwhile can shift the pages; never show a row twice.
      const fresh = chunk.items.filter((item) => !seen.current.has(item.id));
      fresh.forEach((item) => seen.current.add(item.id));
      nextPage.current += 1;
      setItems((current) => [...current, ...fresh]);
      setMore(chunk.hasMore);
      setStatus("idle");
    } catch {
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }, [loadMore]);

  useEffect(() => {
    const target = sentinel.current;
    if (!target || !more || status !== "idle") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void load();
      },
      { rootMargin: "400px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [more, status, items.length, load]);

  return (
    <>
      {children}
      {items.map((item) => item.node)}
      {more ? (
        <tr ref={sentinel} data-testid="more-rows">
          <td colSpan={colSpan} className="px-4 py-4 text-center text-sm text-slate-500">
            {status === "error" ? (
              <button
                type="button"
                onClick={() => void load()}
                className="cursor-pointer rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                {labels.retry}
              </button>
            ) : (
              <span role="status">{status === "loading" ? labels.loading : ""}</span>
            )}
          </td>
        </tr>
      ) : null}
    </>
  );
}
