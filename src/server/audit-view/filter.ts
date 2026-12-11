// The audit log filters as they arrive from the address bar or the browser: plain
// strings, never trusted.
export const AREAS = {
  auth: "auth.",
  product: "product.",
  inventory: "inventory.",
  sale: "sale.",
  settings: "settings.",
  customer: "customer.",
  customer_group: "customer_group.",
  category: "category.",
  tax_rate: "tax_rate.",
  user: "user.",
  role: "role.",
} as const;

// Successful sign-ins and sign-outs are no longer recorded. Entries written before that
// stay in the table (the log can't be edited) but are left out of the screen.
export const HIDDEN_ACTIONS = ["auth.login", "auth.logout"];

export type Area = keyof typeof AREAS;

export type AuditListParams = { q: string; area: string; actor: string; from: string; to: string };

export type AuditFilter = {
  q: string;
  area: Area | null;
  // A user id, "none" for entries without a signed-in person, or null for everyone.
  actor: string | "none" | null;
  // Calendar days in shop time (Asia/Tokyo), "YYYY-MM-DD".
  from: string | null;
  to: string | null;
  page: number;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validDay(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

export function parseAuditFilter(params: Partial<AuditListParams>, page = 1): AuditFilter {
  const area = String(params.area ?? "");
  const actor = String(params.actor ?? "");
  return {
    q: String(params.q ?? "").trim().slice(0, 100),
    area: area in AREAS ? (area as Area) : null,
    actor: actor === "none" ? "none" : uuid.test(actor) ? actor : null,
    from: validDay(String(params.from ?? "")),
    to: validDay(String(params.to ?? "")),
    page,
  };
}
