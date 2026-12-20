import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import { NoAccess } from "@/components/page-chrome";
import { InfiniteRows } from "@/components/infinite-rows";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listCategories } from "@/server/categories/service";
import { parseProductFilter } from "@/server/products/filter";
import { PAGE_SIZE, listProducts } from "@/server/products/service";
import { loadMoreProducts } from "./load-more";
import { ProductTableRow } from "./product-row";
import { ProductSearch } from "./product-search";

export const metadata: Metadata = { title: "Products" };

const text = {
  th: {
    category: "หมวดหมู่ (Category)",
    allCategories: "ทั้งหมด (All)",
    status: "สถานะ (Status)",
    all: "ทั้งหมด (All)",
    active: "เปิดขาย (Active)",
    inactive: "ปิดขาย (Inactive)",
    filter: "กรอง (Filter)",
    stockFilter: "สต็อก (Stock)",
    refillOnly: "ต้องเติมสต็อก (Needs refill)",
    lowOnly: "ใกล้หมด (Low)",
    outOnly: "หมด (Out)",
    add: "+ เพิ่มสินค้า (Add product)",
    importStock: "นำเข้าสินค้า (Import products)",
    prices: "ราคาและภาษี (Prices & tax)",
    empty: "ไม่พบสินค้า (No products found)",
    sku: "SKU",
    name: "ชื่อสินค้า (Name)",
    cat: "หมวดหมู่ (Category)",
    tax: "ภาษี (Tax)",
    price: "ราคา (Price)",
    stock: "สต็อก (Stock)",
    out: "หมด (Out)",
    loading: "กำลังโหลด… (Loading…)",
    retry: "ลองใหม่ (Retry)",
    total: (n: number) => `ทั้งหมด ${n} รายการ (${n} products)`,
    created: "เพิ่มสินค้าแล้ว (Product added)",
    updated: "บันทึกสินค้าแล้ว (Product saved)",
  },
  ja: {
    category: "カテゴリ (Category)",
    allCategories: "すべて (All)",
    status: "状態 (Status)",
    all: "すべて (All)",
    active: "販売中 (Active)",
    inactive: "停止中 (Inactive)",
    filter: "絞り込み (Filter)",
    stockFilter: "在庫 (Stock)",
    refillOnly: "補充が必要 (Needs refill)",
    lowOnly: "僅少 (Low)",
    outOnly: "なし (Out)",
    add: "+ 商品を追加 (Add product)",
    importStock: "商品を取り込み (Import products)",
    prices: "価格・税率 (Prices & tax)",
    empty: "商品が見つかりません (No products found)",
    sku: "SKU",
    name: "商品名 (Name)",
    cat: "カテゴリ (Category)",
    tax: "税率 (Tax)",
    price: "価格 (Price)",
    stock: "在庫 (Stock)",
    out: "なし (Out)",
    loading: "読み込み中… (Loading…)",
    retry: "再試行 (Retry)",
    total: (n: number) => `${n}件 (${n} products)`,
    created: "商品を追加しました (Product added)",
    updated: "商品を保存しました (Product saved)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.view")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const listParams = {
    q: one(params.q),
    category: one(params.category),
    status: one(params.status),
    stock: one(params.stock),
  };
  const filter = parseProductFilter(listParams);

  const t = text[lang];
  const canEdit = hasPermission(user, "product.manage");
  const canAdd = canEdit && hasPermission(user, "product.price.edit") && hasPermission(user, "product.cost.edit");
  const canImport = hasPermission(user, "inventory.adjust");
  const canPrices = hasPermission(user, "product.price.edit");
  const [{ rows, total }, categories] = await Promise.all([
    listProducts(filter),
    listCategories(),
  ]);
  const saved = one(params.saved);

  const selectClass =
    "mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-accent focus:ring-4 focus:ring-accent/15";

  return (
    <div className="space-y-5">
      {saved === "created" || saved === "updated" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {saved === "created" ? t.created : t.updated}
        </p>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="min-w-0 basis-full xl:min-w-64 xl:flex-1 xl:basis-0">
          <ProductSearch lang={lang} defaultValue={filter.q} canEdit={canEdit} />
        </div>
        <div className="w-full sm:w-48">
          <label className="block text-sm font-semibold" htmlFor="category">{t.category}</label>
          <select id="category" name="category" defaultValue={filter.categoryId ?? ""} className={selectClass}>
            <option value="">{t.allCategories}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {lang === "th" ? c.nameTh : c.nameJa}
              </option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-40">
          <label className="block text-sm font-semibold" htmlFor="status">{t.status}</label>
          <select id="status" name="status" defaultValue={filter.status} className={selectClass}>
            <option value="all">{t.all}</option>
            <option value="active">{t.active}</option>
            <option value="inactive">{t.inactive}</option>
          </select>
        </div>
        <div className="w-full sm:w-48">
          <label className="block text-sm font-semibold" htmlFor="stock">{t.stockFilter}</label>
          <select id="stock" name="stock" defaultValue={filter.stock} className={selectClass}>
            <option value="all">{t.all}</option>
            <option value="refill">{t.refillOnly}</option>
            <option value="low">{t.lowOnly}</option>
            <option value="out">{t.outOnly}</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 pb-1.5">
          <button type="submit" className={buttonClasses("search")}>{t.filter}</button>
          {canAdd ? (
            <Link href="/products/new" className={buttonClasses("success")}>{t.add}</Link>
          ) : null}
          {canImport ? (
            <Link href="/products/import" className={buttonClasses("neutral")}>{t.importStock}</Link>
          ) : null}
          {canPrices ? (
            <Link href="/products/prices" className={buttonClasses("neutral")}>{t.prices}</Link>
          ) : null}
        </div>
      </form>

      <p className="text-sm text-slate-500">{t.total(total)}</p>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-16 px-3 py-3" />
                <th className="px-3 py-3">{t.sku}</th>
                <th className="px-3 py-3">{t.name}</th>
                <th className="px-3 py-3">{t.cat}</th>
                <th className="px-3 py-3 text-right">{t.tax}</th>
                <th className="px-3 py-3 text-right">{t.price}</th>
                <th className="px-3 py-3 text-right">{t.stock}</th>
                {canEdit ? <th className="px-3 py-3" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <InfiniteRows
                key={renderKey()}
                initialIds={rows.map((row) => row.id)}
                hasMore={total > PAGE_SIZE}
                loadMore={loadMoreProducts.bind(null, listParams)}
                colSpan={canEdit ? 8 : 7}
                labels={{ loading: t.loading, retry: t.retry }}
              >
                {rows.map((row) => (
                  <ProductTableRow key={row.id} row={row} lang={lang} canEdit={canEdit} />
                ))}
              </InfiniteRows>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
