"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Highlight, SearchCombobox } from "@/components/search-combobox";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";

type Suggestion = { id: string; sku: string; nameTh: string; nameJa: string; barcode: string | null };

const text = {
  th: {
    label: "ดูเฉพาะสินค้า (Look at one product)",
    placeholder: "พิมพ์ชื่อ SKU หรือบาร์โค้ด แล้วเลือกจากรายการ (Type a name, SKU or barcode and choose)",
    empty: "ไม่พบสินค้า (No products found)",
    searching: "กำลังค้นหา… (Searching…)",
    all: "ดูทุกสินค้า (All products)",
  },
  ja: {
    label: "商品を1つ選ぶ (Look at one product)",
    placeholder: "名前・SKU・バーコードを入力して選択 (Type a name, SKU or barcode and choose)",
    empty: "商品が見つかりません (No products found)",
    searching: "検索中… (Searching…)",
    all: "すべての商品 (All products)",
  },
} as const;

// Picks one product from live suggestions; the report is then reloaded for it (the period is kept).
export function ProductPicker({ lang, period, selectedLabel, clearHref }: { lang: Lang; period: string; selectedLabel: string | null; clearHref: string }) {
  const t = text[lang];
  const router = useRouter();
  const go = (item: Suggestion) => router.push(`/reports/products?${period}&product=${item.id}`);
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5 print:hidden">
      <div className="min-w-0 basis-full sm:flex-1">
        <SearchCombobox<Suggestion>
          endpoint="/api/products/suggest"
          label={t.label}
          placeholder={t.placeholder}
          defaultValue={selectedLabel ?? ""}
          emptyText={t.empty}
          loadingText={t.searching}
          onSelect={go}
          onEnter={(_query, found) => {
            if (found.length !== 1) return false;
            go(found[0]);
            return true;
          }}
          renderItem={(item, query) => (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold"><Highlight value={lang === "th" ? item.nameTh : item.nameJa} query={query} /></p>
                <p className="truncate font-mono text-xs text-slate-500"><Highlight value={item.sku} query={query} /></p>
              </div>
            </div>
          )}
        />
      </div>
      {selectedLabel ? <Link href={clearHref} className={`${buttonClasses("neutral")} mb-1.5`}>{t.all}</Link> : null}
    </div>
  );
}
