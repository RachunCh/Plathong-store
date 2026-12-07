import type { ProductFilter } from "./service";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// The list filters as they arrive from the address bar (or from the browser when it
// asks for more rows): plain strings, never trusted.
export type ProductListParams = {
  q: string;
  category: string;
  status: string;
  stock: string;
};

export function parseProductFilter(params: Partial<ProductListParams>, page = 1): ProductFilter {
  const status = String(params.status ?? "");
  const stock = String(params.stock ?? "");
  const category = String(params.category ?? "");
  return {
    q: String(params.q ?? "").slice(0, 100),
    categoryId: uuid.test(category) ? category : null,
    status: status === "active" || status === "inactive" ? status : "all",
    stock: stock === "low" || stock === "out" || stock === "refill" ? stock : "all",
    page,
  };
}
