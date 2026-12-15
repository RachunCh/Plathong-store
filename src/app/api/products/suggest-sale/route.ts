import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";
import { suggestForSale } from "@/server/products/service";
import { suggestSets } from "@/server/sets/service";

// Live search suggestions for the register: the sets whose name matches, then products, each followed by its pack when it has
// one. Checks the session and permission itself and returns only what the popup shows.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user, "product.view")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 100);
  const [sets, found] = await Promise.all([suggestSets(query), suggestForSale(query)]);
  return NextResponse.json([...sets, ...found], {
    headers: { "cache-control": "private, no-store" },
  });
}
