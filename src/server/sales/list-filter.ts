import { validDay } from "@/server/audit-view/filter";

// The sales list filters as they arrive from the address bar (or from the browser when it
// asks for more rows): plain strings, never trusted.
export const PAYMENTS = ["cash", "bank_transfer", "cod"] as const;
// "preparing", "shipped" and "delivered" are deliveries that are not cancelled.
export const KINDS = ["pickup", "delivery", "preparing", "shipped", "delivered"] as const;
export const STATUSES = ["completed", "cancelled"] as const;

export type SaleListParams = {
  q: string;
  from: string;
  to: string;
  payment: string;
  kind: string;
  status: string;
};

export type SaleFilter = {
  q: string;
  // Calendar days in shop time (Asia/Tokyo), "YYYY-MM-DD".
  from: string | null;
  to: string | null;
  payment: (typeof PAYMENTS)[number] | null;
  kind: (typeof KINDS)[number] | null;
  status: (typeof STATUSES)[number] | null;
  page: number;
};

const pick = <T extends string>(options: readonly T[], value: unknown): T | null =>
  options.find((option) => option === value) ?? null;

export function parseSaleFilter(params: Partial<SaleListParams>, page = 1): SaleFilter {
  return {
    q: String(params.q ?? "").trim().slice(0, 100),
    from: validDay(String(params.from ?? "")),
    to: validDay(String(params.to ?? "")),
    payment: pick(PAYMENTS, params.payment),
    kind: pick(KINDS, params.kind),
    status: pick(STATUSES, params.status),
    page,
  };
}
