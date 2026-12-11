import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";
import { salesReportCsv } from "@/server/reports/csv";
import { parseRange } from "@/server/reports/range";
import { loadSalesReport } from "@/server/reports/sales";

// The Sales report as a CSV for the accountant. Checks the session and permission itself.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasPermission(user, "report.sales")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const url = new URL(request.url);
  const { from, to } = parseRange({ from: url.searchParams.get("from") ?? "", to: url.searchParams.get("to") ?? "" });
  const csv = salesReportCsv(await loadSalesReport({ from, to }, 0));
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sales-report-${from}_${to}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
