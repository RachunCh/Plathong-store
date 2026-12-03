import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listCategories } from "@/server/categories/service";
import { CategoryForm } from "./category-form";

export const metadata: Metadata = { title: "Categories" };

const text = {
  th: {
    add: "เพิ่มหมวดหมู่ใหม่ (Add a category)",
    existing: "หมวดหมู่ทั้งหมด (All categories)",
    empty: "ยังไม่มีหมวดหมู่ (No categories yet)",
    inactive: "ปิดใช้งาน (Inactive)",
  },
  ja: {
    add: "カテゴリを追加 (Add a category)",
    existing: "すべてのカテゴリ (All categories)",
    empty: "カテゴリはまだありません (No categories yet)",
    inactive: "無効 (Inactive)",
  },
} as const;

export default async function CategoriesPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const categories = await listCategories();

  return (
    <>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 font-bold">{t.add}</h2>
        <CategoryForm lang={lang} />
      </section>

      <section className="mt-8">
        <h2 className="mb-3 font-bold">{t.existing}</h2>
        {categories.length === 0 ? (
          <p className="text-sm text-slate-500">{t.empty}</p>
        ) : (
          <ul className="space-y-3">
            {categories.map((category) => (
              <li
                key={`${category.id}-${category.nameTh}-${category.nameJa}-${category.sortOrder}-${category.isActive}`}
                className={`rounded-2xl border border-slate-200 bg-white p-5 ${category.isActive ? "" : "opacity-70"}`}
              >
                {!category.isActive ? (
                  <p className="mb-2 text-xs font-semibold text-slate-500">{t.inactive}</p>
                ) : null}
                <CategoryForm lang={lang} category={category} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
