import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listCategories } from "@/server/categories/service";
import { SortableCategories } from "./sortable-categories";

export const metadata: Metadata = { title: "Categories" };

const text = {
  th: {
    add: "+ เพิ่มหมวดหมู่ (Add category)",
    empty: "ยังไม่มีหมวดหมู่ (No categories yet)",
    created: "เพิ่มหมวดหมู่แล้ว (Category added)",
    updated: "บันทึกหมวดหมู่แล้ว (Category saved)",
  },
  ja: {
    add: "+ カテゴリを追加 (Add category)",
    empty: "カテゴリはまだありません (No categories yet)",
    created: "カテゴリを追加しました (Category added)",
    updated: "カテゴリを保存しました (Category saved)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;

export default async function CategoriesPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const categories = await listCategories();
  const savedParam = (await searchParams).saved;
  const saved = Array.isArray(savedParam) ? savedParam[0] : savedParam;

  return (
    <div className="space-y-5">
      {saved === "created" || saved === "updated" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {saved === "created" ? t.created : t.updated}
        </p>
      ) : null}

      <div className="flex justify-end">
        <Link href="/categories/new" className={buttonClasses("success")}>{t.add}</Link>
      </div>

      {categories.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <SortableCategories
          key={renderKey()}
          lang={lang}
          initial={categories.map((category) => ({
            id: category.id,
            nameTh: category.nameTh,
            nameJa: category.nameJa,
            isActive: category.isActive,
            productCount: category.productCount,
          }))}
        />
      )}
    </div>
  );
}
