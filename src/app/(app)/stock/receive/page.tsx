import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { MAX_RECEIVE_LINES } from "@/server/stock/receive";
import { ReceiveForm } from "./receive-form";

export const metadata: Metadata = { title: "Receive stock" };

// Adds stock to many products at once.
export default async function ReceiveStockPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "inventory.adjust")) return <NoAccess lang={lang} />;
  // A new key on every visit: opening the page again (from the menu, after a save) always starts an empty
  // list, never the "Stock received" screen of the last time.
  return <ReceiveForm key={renderKey()} lang={lang} maxLines={MAX_RECEIVE_LINES} />;
}
