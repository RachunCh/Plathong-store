import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getPackName } from "@/server/pack-names/service";
import { PackNameForm } from "../pack-name-form";

export const metadata: Metadata = { title: "Edit pack name" };

export default async function EditPackNamePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const packName = await getPackName(id);
  if (!packName) notFound();

  // Only what the form shows is sent to the browser.
  return (
    <PackNameForm
      key={packName.updatedAt}
      lang={lang}
      packName={{
        id: packName.id,
        nameTh: packName.nameTh,
        nameJa: packName.nameJa,
        isActive: packName.isActive,
      }}
    />
  );
}
