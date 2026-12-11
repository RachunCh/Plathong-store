"use client";

import Link from "next/link";
import { Fragment, useActionState } from "react";
import { FormStatus, SubmitButton } from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import { MODULE_LABELS } from "@/db/seed/access-data";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveRoles } from "@/server/roles/actions";
import type { RoleMatrix } from "@/server/roles/service";

const text = {
  th: {
    permission: "สิทธิ์ (Permission)",
    save: "บันทึก (Save)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    ownerNote: "เจ้าของมีทุกสิทธิ์เสมอ และสิทธิ์ใหม่ที่เพิ่มเข้ามาในระบบจะเป็นของเจ้าของโดยอัตโนมัติ (The Owner always has every permission, including new ones added to the system)",
    newNote: "ฟีเจอร์หรือหน้าใหม่จะเพิ่มสิทธิ์ของตัวเองให้อัตโนมัติ และจะปรากฏที่นี่ โดยมีค่าเริ่มต้นสำหรับผู้ดูแลและพนักงาน คุณปรับได้ที่นี่ (A new feature or page adds its own permission automatically and shows up here with a default for Admin and Staff, which you can change)",
    ownerOnly: "ให้ได้เฉพาะเจ้าของ (Owner only)",
    planned: "ยังไม่ได้ใช้ (not used yet)",
  },
  ja: {
    permission: "権限 (Permission)",
    save: "保存 (Save)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    ownerNote: "オーナーは常にすべての権限を持ち、新しく追加された権限も自動的にオーナーのものになります (The Owner always has every permission, including new ones added to the system)",
    newNote: "新しい機能やページは、自分の権限を自動的に追加してここに表示されます。管理者とスタッフの初期値が設定され、ここで変更できます (A new feature or page adds its own permission automatically and shows up here with a default for Admin and Staff, which you can change)",
    ownerOnly: "オーナーのみ (Owner only)",
    planned: "未使用 (not used yet)",
  },
} as const;

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function RolesForm({ lang, matrix }: { lang: Lang; matrix: RoleMatrix }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveRoles, initialFormState);
  const roleName = (role: RoleMatrix["roles"][number]) => `${lang === "th" ? role.nameTh : role.nameJa} (${capitalize(role.code)})`;
  const has = (roleCode: string, permissionCode: string) => matrix.granted[roleCode]?.includes(permissionCode) ?? false;

  // Group by module, in the order the permissions are defined.
  const modules: string[] = [];
  for (const permission of matrix.permissions) if (!modules.includes(permission.module)) modules.push(permission.module);
  const editable = matrix.roles.filter((role) => !role.isOwner);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="roles" value={editable.map((role) => role.code).join(",")} />
      <div className="space-y-1 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
        <p>{t.ownerNote}</p>
        <p>{t.newNote}</p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[40rem] text-left text-sm" data-testid="roles-table">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">{t.permission}</th>
              {matrix.roles.map((role) => (
                <th key={role.code} className="px-3 py-3 text-center">{roleName(role)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((module) => {
              const label = MODULE_LABELS[module];
              return (
                <Fragment key={module}>
                  <tr className="bg-slate-50">
                    <th colSpan={matrix.roles.length + 1} className="px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                      {label ? `${lang === "th" ? label.th : label.ja} (${label.en})` : module}
                    </th>
                  </tr>
                  {matrix.permissions.filter((permission) => permission.module === module).map((permission) => (
                    <tr key={permission.code} className="border-t border-slate-100" data-permission={permission.code}>
                      <td className="px-4 py-2">
                        <p className="font-semibold">
                          {lang === "th" ? permission.nameTh : permission.nameJa} <span className="font-normal text-slate-500">({permission.nameEn})</span>
                        </p>
                        <p className="font-mono text-xs text-slate-400">
                          {permission.code}
                          {permission.ownerOnly ? <span className="ml-2 font-sans font-semibold text-amber-700">{t.ownerOnly}</span> : null}
                          {permission.planned ? <span className="ml-2 font-sans text-slate-500">{t.planned}</span> : null}
                        </p>
                      </td>
                      {matrix.roles.map((role) => {
                        const locked = role.isOwner || permission.ownerOnly;
                        return (
                          <td key={role.code} className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              name={`grant:${role.code}:${permission.code}`}
                              defaultChecked={role.isOwner ? true : permission.ownerOnly ? false : has(role.code, permission.code)}
                              disabled={locked}
                              aria-label={`${capitalize(role.code)}: ${permission.nameEn}`}
                              className="size-5 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel={t.pending}>{t.save}</SubmitButton>
        <Link href="/dashboard" className={buttonClasses("neutral")}>{t.cancel}</Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
