import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";
import { suggestCustomers } from "@/server/customers/service";

// Live search suggestions. Checks the session and permission itself and returns
// only the fields the popup shows.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user, "customer.view")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 100);
  return NextResponse.json(await suggestCustomers(query), {
    headers: { "cache-control": "private, no-store" },
  });
}
