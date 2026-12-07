import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import { StatusBadge } from "@/components/status-badge";
import type { Lang } from "@/lib/language";
import type { CustomerRow as Row } from "@/server/customers/service";

const text = {
  th: { active: "ใช้งาน (Active)", inactive: "ปิดใช้งาน (Inactive)", edit: "แก้ไข (Edit)" },
  ja: { active: "有効 (Active)", inactive: "無効 (Inactive)", edit: "編集 (Edit)" },
} as const;

export function CustomerTableRow({ row, lang, canEdit }: { row: Row; lang: Lang; canEdit: boolean }) {
  const t = text[lang];
  return (
    <tr className={row.isActive ? "" : "bg-slate-50 text-slate-400"}>
      <td className="px-4 py-2 font-semibold">{row.name}</td>
      <td className="px-3 py-2">{row.phone ?? "—"}</td>
      <td className="px-3 py-2">
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{row.groupName}</span>
      </td>
      <td className="px-3 py-2">
        <StatusBadge active={row.isActive} labels={{ active: t.active, inactive: t.inactive }} />
      </td>
      {canEdit ? (
        <td className="px-3 py-2 text-right">
          <Link href={`/customers/${row.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
        </td>
      ) : null}
    </tr>
  );
}
