import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listAssignableRoles } from "@/server/users/service";
import { UserForm } from "../user-form";

export const metadata: Metadata = { title: "Add user" };

export default async function NewUserPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "user.manage")) return <NoAccess lang={lang} />;

  const roles = await listAssignableRoles({ id: user.id, roleCode: user.role.code });
  return (
    <UserForm
      key={roles.map((role) => role.id).join()}
      lang={lang}
      roles={roles.map((role) => ({
        id: role.id,
        code: role.code,
        label: lang === "th" ? role.nameTh : role.nameJa,
      }))}
    />
  );
}
