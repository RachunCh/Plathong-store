import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";
import { suggestNextSku } from "@/server/products/service";

// A fresh automatic product code, fetched when the new-product form opens so a
// cached copy of the page can never offer a code that is already taken.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user, "product.manage")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  return NextResponse.json(
    { sku: await suggestNextSku() },
    { headers: { "cache-control": "private, no-store" } },
  );
}
