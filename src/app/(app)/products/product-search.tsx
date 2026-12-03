"use client";

import { useRouter } from "next/navigation";
import { Highlight, SearchCombobox } from "@/components/search-combobox";
import type { Lang } from "@/lib/language";

// Matches what /api/products/suggest returns; nothing else is sent.
type Suggestion = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  standardPrice: number;
  stockQuantity: number;
  imageUrl: string | null;
};

const text = {
  th: {
    label: "ค้นหาสินค้า (Search products)",
    placeholder: "พิมพ์ชื่อ (ไทย/ญี่ปุ่น), SKU หรือบาร์โค้ด (Type name, SKU or barcode)",
    empty: "ไม่พบสินค้า (No products found)",
    loading: "กำลังค้นหา… (Searching…)",
    stock: "สต็อก (Stock)",
  },
  ja: {
    label: "商品を検索 (Search products)",
    placeholder: "名前（タイ語/日本語）、SKU、バーコード (Type name, SKU or barcode)",
    empty: "商品が見つかりません (No products found)",
    loading: "検索中… (Searching…)",
    stock: "在庫 (Stock)",
  },
} as const;

// Search box for the product list: suggestions pop up while typing. Choosing one
// opens the product (or, without edit permission, filters the list to it);
// pressing Enter filters the list by what was typed.
export function ProductSearch({
  lang,
  defaultValue,
  canEdit,
}: {
  lang: Lang;
  defaultValue: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const t = text[lang];

  return (
    <SearchCombobox<Suggestion>
      endpoint="/api/products/suggest"
      name="q"
      label={t.label}
      placeholder={t.placeholder}
      defaultValue={defaultValue}
      emptyText={t.empty}
      loadingText={t.loading}
      onSelect={(item) =>
        router.push(
          canEdit
            ? `/products/${item.id}`
            : `/products?q=${encodeURIComponent(item.sku)}`,
        )
      }
      renderItem={(item, query) => {
        const primary = lang === "th" ? item.nameTh : item.nameJa;
        const secondary = lang === "th" ? item.nameJa : item.nameTh;
        return (
          <div className="flex items-center gap-3">
            <div className="size-10 shrink-0 overflow-hidden rounded-lg bg-slate-100">
              {item.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- small thumbnail from the photo bucket
                <img src={item.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                <Highlight value={primary} query={query} />
              </p>
              <p className="truncate text-xs text-slate-500">
                <span className="font-mono">
                  <Highlight value={item.sku} query={query} />
                </span>
                {" · "}
                <Highlight value={secondary} query={query} />
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold">¥{item.standardPrice.toLocaleString("ja-JP")}</p>
              <p className="text-xs text-slate-500">
                {t.stock} {item.stockQuantity}
              </p>
            </div>
          </div>
        );
      }}
    />
  );
}
