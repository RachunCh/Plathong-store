import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { loadRoleMatrix } from "@/server/roles/service";
import { RolesForm } from "./roles-form";

export const metadata: Metadata = { title: "Roles & permissions" };

const text = {
  th: {
    updated: "บันทึกสิทธิ์แล้ว มีผลทันที (Permissions saved; they apply at once)",
    unchanged: "ไม่มีการเปลี่ยนแปลง (Nothing changed)",
  },
  ja: {
    updated: "権限を保存しました。すぐに反映されます (Permissions saved; they apply at once)",
    unchanged: "変更はありません (Nothing changed)",
  },
} as const;

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "role.manage")) return <NoAccess lang={lang} />;

  const saved = (await searchParams).saved;
  const state = Array.isArray(saved) ? saved[0] : saved;
  const matrix = await loadRoleMatrix();
  const t = text[lang];

  return (
    <div className="space-y-5">
      {state === "updated" || state === "unchanged" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {state === "updated" ? t.updated : t.unchanged}
        </p>
      ) : null}
      <RolesForm lang={lang} matrix={matrix} />
    </div>
  );
}
