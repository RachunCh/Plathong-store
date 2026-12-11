import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { StatusBadge } from "@/components/status-badge";
import { hasPermission, requireUser } from "@/server/auth/session";
import { canManageUser, listUsers } from "@/server/users/service";

export const metadata: Metadata = { title: "Users" };

const text = {
  th: {
    add: "+ เพิ่มผู้ใช้ (Add user)",
    name: "ชื่อ (Name)",
    email: "อีเมล (Email)",
    role: "บทบาท (Role)",
    status: "สถานะ (Status)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    edit: "แก้ไข (Edit)",
    you: "คุณ (You)",
    total: (n: number) => `${n} บัญชี (${n} users)`,
    created: "เพิ่มผู้ใช้แล้ว และส่งลิงก์ตั้งรหัสผ่านทางอีเมลแล้ว (User added; set-password link emailed)",
    updated: "บันทึกผู้ใช้แล้ว (User saved)",
  },
  ja: {
    add: "+ ユーザーを追加 (Add user)",
    name: "名前 (Name)",
    email: "メール (Email)",
    role: "役割 (Role)",
    status: "状態 (Status)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    edit: "編集 (Edit)",
    you: "あなた (You)",
    total: (n: number) => `${n}件 (${n} users)`,
    created: "ユーザーを追加し、パスワード設定リンクをメールで送信しました (User added; set-password link emailed)",
    updated: "ユーザーを保存しました (User saved)",
  },
} as const;

const roleStyle: Record<string, string> = {
  owner: "bg-amber-50 text-amber-700 ring-amber-200",
  admin: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  staff: "bg-slate-100 text-slate-600 ring-slate-200",
};

type Params = Record<string, string | string[] | undefined>;

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const current = await requireUser();
  const lang = current.preferredLanguage;
  if (!hasPermission(current, "user.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const actor = { id: current.id, roleCode: current.role.code };
  const users = await listUsers(actor);
  const savedParam = (await searchParams).saved;
  const saved = Array.isArray(savedParam) ? savedParam[0] : savedParam;

  return (
    <div className="space-y-5">
      {saved === "created" || saved === "updated" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {saved === "created" ? t.created : t.updated}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{t.total(users.length)}</p>
        <Link href="/users/new" className={buttonClasses("success")}>{t.add}</Link>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">{t.name}</th>
              <th className="px-3 py-3">{t.email}</th>
              <th className="px-3 py-3">{t.role}</th>
              <th className="px-3 py-3">{t.status}</th>
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((row) => (
              <tr key={row.id} className={row.isActive ? "" : "bg-slate-50 text-slate-400"}>
                <td className="px-4 py-2 font-semibold">
                  {row.displayName}
                  {row.id === current.id ? (
                    <span className="ml-2 rounded-full bg-indigo-50 px-2 text-[10px] font-semibold text-indigo-600">{t.you}</span>
                  ) : null}
                </td>
                <td className="px-3 py-2">{row.email ?? "—"}</td>
                <td className="px-3 py-2">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${roleStyle[row.roleCode] ?? roleStyle.staff}`}>
                    {lang === "th" ? row.roleNameTh : row.roleNameJa}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <StatusBadge active={row.isActive} labels={{ active: t.active, inactive: t.inactive }} />
                </td>
                <td className="px-3 py-2 text-right">
                  {canManageUser(actor, row.id, row.roleCode) ? (
                    <Link href={`/users/${row.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
