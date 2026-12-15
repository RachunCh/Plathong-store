import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { MAX_SET_ITEMS } from "@/server/sets/schema";
import { getSet } from "@/server/sets/service";
import { SetForm } from "../set-form";

export const metadata: Metadata = { title: "Edit set" };

export default async function EditSetPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const set = await getSet(id);
  if (!set) notFound();

  // A new key after every save, so a reopened form never shows old values.
  return <SetForm key={set.updatedAt} lang={lang} maxItems={MAX_SET_ITEMS} set={set} />;
}
