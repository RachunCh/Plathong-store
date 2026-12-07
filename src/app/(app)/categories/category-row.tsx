import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import { StatusBadge } from "@/components/status-badge";
import type { Lang } from "@/lib/language";
import type { CategoryRow as Row } from "@/server/categories/service";

const text = {
  th: { active: "ใช้งาน (Active)", inactive: "ปิดใช้งาน (Inactive)", edit: "แก้ไข (Edit)" },
  ja: { active: "有効 (Active)", inactive: "無効 (Inactive)", edit: "編集 (Edit)" },
} as const;

export function CategoryTableRow({ category, lang }: { category: Row; lang: Lang }) {
  const t = text[lang];
  return (
    <tr className={category.isActive ? "" : "bg-slate-50 text-slate-400"}>
      <td className="px-4 py-2 text-right text-slate-500">{category.sortOrder}</td>
      <td className="px-3 py-2">
        <p className="font-semibold">{lang === "th" ? category.nameTh : category.nameJa}</p>
        <p className="text-xs text-slate-500">{lang === "th" ? category.nameJa : category.nameTh}</p>
      </td>
      <td className="px-3 py-2 text-right">{category.productCount}</td>
      <td className="px-3 py-2">
        <StatusBadge active={category.isActive} labels={{ active: t.active, inactive: t.inactive }} />
      </td>
      <td className="px-3 py-2 text-right">
        <Link href={`/categories/${category.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
      </td>
    </tr>
  );
}
