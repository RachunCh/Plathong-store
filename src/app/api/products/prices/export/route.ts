import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";
import { priceAccessOf } from "@/server/price-update/access";
import { loadPriceExport, priceExportCsv, priceExportXlsx } from "@/server/price-update/export";

// The price file (xlsx, or csv with ?format=csv). Checks the session and permission itself; the cost and tax rate
// columns are only there for people who may change them.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasPermission(user, "product.price.edit")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const data = await loadPriceExport(priceAccessOf(user));
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
  const headers = { "cache-control": "private, no-store" };
  if (new URL(request.url).searchParams.get("format") === "csv") {
    return new NextResponse(priceExportCsv(data), {
      headers: { ...headers, "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="prices-${day}.csv"` },
    });
  }
  return new NextResponse(await priceExportXlsx(data), {
    headers: {
      ...headers,
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="prices-${day}.xlsx"`,
    },
  });
}
