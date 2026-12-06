import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import { NoAccess } from "@/components/page-chrome";
import { ZoomableImage } from "@/components/zoomable-image";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listCategories } from "@/server/categories/service";
import {
  PAGE_SIZE,
  type ProductFilter,
  listProducts,
} from "@/server/products/service";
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
    manageStock: "สต็อก (Stock)",
    add: "+ เพิ่มสินค้า (Add product)",
    empty: "ไม่พบสินค้า (No products found)",
    viewPhoto: "ดูรูปขนาดเต็ม (View photo)",
    closePhoto: "ปิด (Close)",
    sku: "SKU",
    name: "ชื่อสินค้า (Name)",
    cat: "หมวดหมู่ (Category)",
    tax: "ภาษี (Tax)",
    price: "ราคา (Price)",
    stock: "สต็อก (Stock)",
    low: "ต่ำ (Low)",
    out: "หมด (Out)",
    off: "ปิดขาย (Off)",
    edit: "แก้ไข (Edit)",
    prev: "← ก่อนหน้า (Previous)",
    next: "ถัดไป (Next) →",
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
    manageStock: "在庫 (Stock)",
    add: "+ 商品を追加 (Add product)",
    empty: "商品が見つかりません (No products found)",
    viewPhoto: "写真を拡大 (View photo)",
    closePhoto: "閉じる (Close)",
    sku: "SKU",
    name: "商品名 (Name)",
    cat: "カテゴリ (Category)",
    tax: "税率 (Tax)",
    price: "価格 (Price)",
    stock: "在庫 (Stock)",
    low: "僅少 (Low)",
    out: "なし (Out)",
    off: "停止 (Off)",
    edit: "編集 (Edit)",
    prev: "← 前へ (Previous)",
    next: "次へ (Next) →",
    total: (n: number) => `${n}件 (${n} products)`,
    created: "商品を追加しました (Product added)",
    updated: "商品を保存しました (Product saved)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.view")) return <NoAccess lang={lang} />;

  const params = await searchParams;
  const status = one(params.status);
  const stock = one(params.stock);
  const filter: ProductFilter = {
    q: one(params.q).slice(0, 100),
    categoryId: uuid.test(one(params.category)) ? one(params.category) : null,
    status: status === "active" || status === "inactive" ? status : "all",
    stock: stock === "low" || stock === "out" || stock === "refill" ? stock : "all",
    page: Math.max(1, Math.min(10000, Number.parseInt(one(params.page), 10) || 1)),
  };

  const t = text[lang];
  const canEdit = hasPermission(user, "product.manage");
  const canAdd = canEdit && hasPermission(user, "product.price.edit");
  const [{ rows, total }, categories] = await Promise.all([
    listProducts(filter),
    listCategories(),
  ]);
  const saved = one(params.saved);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const link = (page: number) => {
    const next = new URLSearchParams();
    if (filter.q) next.set("q", filter.q);
    if (filter.categoryId) next.set("category", filter.categoryId);
    if (filter.status !== "all") next.set("status", filter.status);
    if (filter.stock !== "all") next.set("stock", filter.stock);
    if (page > 1) next.set("page", String(page));
    const query = next.toString();
    return query ? `/products?${query}` : "/products";
  };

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
        <div className="flex gap-2 pb-1.5">
          <button type="submit" className={buttonClasses("search")}>{t.filter}</button>
          {canAdd ? (
            <Link href="/products/new" className={buttonClasses("success")}>{t.add}</Link>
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
              {rows.map((row) => {
                const primary = lang === "th" ? row.nameTh : row.nameJa;
                const secondary = lang === "th" ? row.nameJa : row.nameTh;
                const category = lang === "th" ? row.categoryNameTh : row.categoryNameJa;
                const out = row.stockQuantity === 0;
                const low = !out && row.stockQuantity <= row.lowStockThreshold;
                return (
                  <tr key={row.id} className={row.isActive ? "" : "bg-slate-50 text-slate-400"}>
                    <td className="px-3 py-2">
                      <div className="size-10 overflow-hidden rounded-lg bg-slate-100">
                        {row.imageUrl ? (
                          <ZoomableImage
                            src={row.imageUrl}
                            labels={{ view: t.viewPhoto, close: t.closePhoto }}
                            className="size-full"
                          />
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{row.sku}</td>
                    <td className="px-3 py-2">
                      <p className="font-semibold">{primary}</p>
                      <p className="text-xs text-slate-500">{secondary}</p>
                      {!row.isActive ? (
                        <span className="mt-0.5 inline-block rounded-full bg-slate-200 px-2 text-[10px] font-semibold text-slate-600">{t.off}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">{category ?? "—"}</td>
                    <td className="px-3 py-2 text-right">{Number(row.ratePercentage)}%</td>
                    <td className="px-3 py-2 text-right font-semibold">¥{row.standardPrice.toLocaleString("ja-JP")}</td>
                    <td className="px-3 py-2 text-right">
                      <Link href={`/products/${row.id}/stock`} title={t.manageStock} className="font-semibold underline decoration-dotted underline-offset-4 hover:decoration-solid">
                        {row.stockQuantity}
                      </Link>
                      {out ? (
                        <span className="ml-2 rounded-full bg-red-100 px-2 text-[10px] font-semibold text-red-700">{t.out}</span>
                      ) : low ? (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 text-[10px] font-semibold text-amber-700">{t.low}</span>
                      ) : null}
                    </td>
                    {canEdit ? (
                      <td className="px-3 py-2 text-right">
                        <Link href={`/products/${row.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 ? (
        <nav className="flex items-center justify-between text-sm" aria-label="Pages">
          {filter.page > 1 ? (
            <Link href={link(filter.page - 1)} className={buttonClasses("neutral")}>{t.prev}</Link>
          ) : <span />}
          <span className="text-slate-500">{filter.page} / {pages}</span>
          {filter.page < pages ? (
            <Link href={link(filter.page + 1)} className={buttonClasses("neutral")}>{t.next}</Link>
          ) : <span />}
        </nav>
      ) : null}
    </div>
  );
}
