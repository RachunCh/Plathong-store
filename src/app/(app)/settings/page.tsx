import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getStoreSettingsForForm } from "@/server/settings/service";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Store details" };

const saved = {
  th: "บันทึกข้อมูลร้านแล้ว (Store details saved)",
  ja: "店舗情報を保存しました (Store details saved)",
} as const;

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "settings.manage")) return <NoAccess lang={lang} />;

  const settings = await getStoreSettingsForForm();
  const savedParam = (await searchParams).saved;
  const justSaved = (Array.isArray(savedParam) ? savedParam[0] : savedParam) === "updated";
  const { updatedAt, ...values } = settings ?? {
    companyNameJa: "",
    companyNameEn: "",
    postalCode: "",
    addressJa: "",
    addressEn: "",
    phone: "",
    email: null,
    tNumber: null,
    updatedAt: "new",
  };

  return (
    <div className="space-y-5">
      {justSaved ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {saved[lang]}
        </p>
      ) : null}
      <SettingsForm key={updatedAt} lang={lang} settings={values} />
    </div>
  );
}
