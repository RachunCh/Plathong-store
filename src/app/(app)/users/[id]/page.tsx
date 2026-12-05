import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import {
  canManageUser,
  getUser,
  listAssignableRoles,
} from "@/server/users/service";
import { ResetPasswordForm, UserForm } from "../user-form";

export const metadata: Metadata = { title: "Edit user" };

export default async function EditUserPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const current = await requireUser();
  const lang = current.preferredLanguage;
  if (!hasPermission(current, "user.manage")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const actor = { id: current.id, roleCode: current.role.code };
  const target = await getUser(id);
  if (!target) notFound();
  if (!canManageUser(actor, id, target.roleCode)) return <NoAccess lang={lang} />;

  const roles = await listAssignableRoles(actor);
  // The user's current role is always shown, even if the actor can't assign it.
  const roleLabel = (role: { nameTh: string; nameJa: string }) =>
    lang === "th" ? role.nameTh : role.nameJa;
  const roleOptions = roles.map((role) => ({
    id: role.id,
    code: role.code,
    label: roleLabel(role),
  }));
  if (!roleOptions.some((role) => role.id === target.roleId)) {
    roleOptions.unshift({ id: target.roleId, code: target.roleCode, label: roleLabel({ nameTh: target.roleNameTh, nameJa: target.roleNameJa }) });
  }

  return (
    <div className="space-y-5">
      <UserForm
        key={`${target.displayName}-${target.roleId}-${target.preferredLanguage}-${target.isActive}`}
        lang={lang}
        isSelf={id === current.id}
        roles={roleOptions}
        user={{
          id: target.id,
          email: target.email,
          displayName: target.displayName,
          roleId: target.roleId,
          preferredLanguage: target.preferredLanguage,
          isActive: target.isActive,
        }}
      />
      <ResetPasswordForm lang={lang} userId={target.id} />
    </div>
  );
}
