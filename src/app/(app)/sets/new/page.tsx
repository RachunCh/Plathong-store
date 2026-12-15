import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { MAX_SET_ITEMS } from "@/server/sets/schema";
import { SetForm } from "../set-form";

export const metadata: Metadata = { title: "Add set" };

export default async function NewSetPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;
  // A new key on every visit: opening the page again always starts an empty form.
  return <SetForm key={renderKey()} lang={lang} maxItems={MAX_SET_ITEMS} />;
}
