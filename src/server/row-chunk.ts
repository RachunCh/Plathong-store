import type { ReactNode } from "react";

// One batch of table rows for infinite scroll. Rows are rendered on the server (the
// same components as the first page) and sent as ready-made elements.
export type RowChunk = {
  items: { id: string; node: ReactNode }[];
  hasMore: boolean;
};

export const EMPTY_CHUNK: RowChunk = { items: [], hasMore: false };

// The page number comes from the browser; keep it a sane whole number.
export function cleanPage(value: unknown): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= 10000 ? page : 1;
}
