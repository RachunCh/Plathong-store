"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormStatus, SubmitButton } from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import { MODULE_LABELS } from "@/db/seed/access-data";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveRoles } from "@/server/roles/actions";
import type { RoleMatrix } from "@/server/roles/service";

const text = {
  th: {
    save: "บันทึก (Save)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    ownerNote: "เจ้าของมีทุกสิทธิ์เสมอ และสิทธิ์ใหม่ที่เพิ่มเข้ามาในระบบจะเป็นของเจ้าของโดยอัตโนมัติ (The Owner always has every permission, including new ones added to the system)",
    newNote: "ฟีเจอร์หรือหน้าใหม่จะเพิ่มสิทธิ์ของตัวเองให้อัตโนมัติ และจะปรากฏที่นี่ โดยมีค่าเริ่มต้นสำหรับผู้ดูแลและพนักงาน คุณปรับได้ที่นี่ (A new feature or page adds its own permission automatically and shows up here with a default for Admin and Staff, which you can change)",
    ownerOnly: "ให้ได้เฉพาะเจ้าของ (Owner only)",
    planned: "ยังไม่ได้ใช้ (not used yet)",
  },
  ja: {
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

      <div className="space-y-4" data-testid="roles-table">
        {modules.map((module) => {
          const label = MODULE_LABELS[module];
          const permissions = matrix.permissions.filter((permission) => permission.module === module);
          return (
            <section key={module} className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label={label?.en ?? module}>
              <table className="w-full min-w-[36rem] table-fixed text-left text-sm">
                <colgroup>
                  <col />
                  {matrix.roles.map((role) => (
                    <col key={role.code} className="w-28 sm:w-36" />
                  ))}
                </colgroup>
                <thead>
                  <tr className="border-b border-indigo-200 bg-indigo-50">
                    <th className="border-l-4 border-indigo-500 px-4 py-2.5 align-middle">
                      <span className="text-base font-bold text-indigo-950">{label ? lang === "th" ? label.th : label.ja : module}</span>
                      {label ? <span className="ml-1.5 text-sm font-semibold text-indigo-700">({label.en})</span> : null}
                      <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-indigo-700">{permissions.length}</span>
                    </th>
                    {matrix.roles.map((role) => (
                      <th key={role.code} className="px-2 py-2.5 text-center align-middle text-xs font-semibold text-indigo-900">{roleName(role)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {permissions.map((permission) => (
                    <tr key={permission.code} className="hover:bg-slate-50" data-permission={permission.code}>
                      <td className="py-2.5 pl-5 pr-3">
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
                          <td key={role.code} className="px-2 py-2.5 text-center">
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
                </tbody>
              </table>
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel={t.pending}>{t.save}</SubmitButton>
        <Link href="/dashboard" className={buttonClasses("neutral")}>{t.cancel}</Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
