import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { InfiniteRows } from "@/components/infinite-rows";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { CATEGORIES_PAGE_SIZE, listCategoriesPage } from "@/server/categories/service";
import { CategoryTableRow } from "./category-row";
import { loadMoreCategories } from "./load-more";

export const metadata: Metadata = { title: "Categories" };

const text = {
  th: {
    add: "+ เพิ่มหมวดหมู่ (Add category)",
    empty: "ยังไม่มีหมวดหมู่ (No categories yet)",
    order: "ลำดับ (Order)",
    name: "ชื่อ (Name)",
    products: "สินค้า (Products)",
    status: "สถานะ (Status)",
    loading: "กำลังโหลด… (Loading…)",
    retry: "ลองใหม่ (Retry)",
    created: "เพิ่มหมวดหมู่แล้ว (Category added)",
    updated: "บันทึกหมวดหมู่แล้ว (Category saved)",
  },
  ja: {
    add: "+ カテゴリを追加 (Add category)",
    empty: "カテゴリはまだありません (No categories yet)",
    order: "並び順 (Order)",
    name: "名前 (Name)",
    products: "商品 (Products)",
    status: "状態 (Status)",
    loading: "読み込み中… (Loading…)",
    retry: "再試行 (Retry)",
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
  const { rows: categories, total } = await listCategoriesPage(1);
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
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-right">{t.order}</th>
                <th className="px-3 py-3">{t.name}</th>
                <th className="px-3 py-3 text-right">{t.products}</th>
                <th className="px-3 py-3">{t.status}</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <InfiniteRows
                key={renderKey()}
                initialIds={categories.map((category) => category.id)}
                hasMore={total > CATEGORIES_PAGE_SIZE}
                loadMore={loadMoreCategories}
                colSpan={5}
                labels={{ loading: t.loading, retry: t.retry }}
              >
                {categories.map((category) => (
                  <CategoryTableRow key={category.id} category={category} lang={lang} />
                ))}
              </InfiniteRows>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
