import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";
import { productSalesCsv } from "@/server/reports/csv";
import { loadProductSales, parseProductSort } from "@/server/reports/products";
import { parseRange } from "@/server/reports/range";

// Sales by product as a CSV (every product sold in the period). Checks the session and permission itself.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasPermission(user, "report.sales")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const url = new URL(request.url);
  const { from, to } = parseRange({ from: url.searchParams.get("from") ?? "", to: url.searchParams.get("to") ?? "" });
  const csv = productSalesCsv(await loadProductSales({ from, to }, { sort: parseProductSort(url.searchParams.get("sort") ?? ""), limit: null }));
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sales-by-product-${from}_${to}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
