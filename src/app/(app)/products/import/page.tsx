import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import products" };

export default async function ImportStockPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "inventory.adjust")) return <NoAccess lang={lang} />;
  // A new key on every visit, so the page never comes back showing the result of the last import.
  return <ImportForm key={renderKey()} lang={lang} />;
}
