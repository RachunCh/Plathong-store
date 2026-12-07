import type { CustomerFilter } from "./service";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// The list filters as they arrive from the address bar (or from the browser when it
// asks for more rows): plain strings, never trusted.
export type CustomerListParams = { q: string; group: string; status: string };

export function parseCustomerFilter(params: Partial<CustomerListParams>, page = 1): CustomerFilter {
  const status = String(params.status ?? "");
  const group = String(params.group ?? "");
  return {
    q: String(params.q ?? "").slice(0, 100),
    groupId: uuid.test(group) ? group : null,
    status: status === "active" || status === "inactive" ? status : "all",
    page,
  };
}
