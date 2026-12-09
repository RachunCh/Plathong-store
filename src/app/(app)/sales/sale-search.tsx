"use client";

import { useRouter } from "next/navigation";
import { Highlight, SearchCombobox } from "@/components/search-combobox";
import type { Lang } from "@/lib/language";
import { formatTokyoDateTime, yen } from "@/lib/receipt";

// Matches what /api/sales/suggest returns; nothing else is sent.
type Suggestion = {
  id: string;
  receiptNumber: string;
  createdAt: string;
  name: string | null;
  total: number;
  status: "completed" | "cancelled";
};

const text = {
  th: {
    label: "ค้นหาการขาย (Search sales)",
    placeholder: "เลขที่ใบเสร็จ ชื่อลูกค้า หรือเลขพัสดุ (Receipt no., name or tracking no.)",
    empty: "ไม่พบรายการขาย (No sales found)",
    loading: "กำลังค้นหา… (Searching…)",
    cancelled: "ยกเลิก (Cancelled)",
  },
  ja: {
    label: "販売を検索 (Search sales)",
    placeholder: "レシート番号・顧客名・お問い合わせ番号 (Receipt no., name or tracking no.)",
    empty: "販売が見つかりません (No sales found)",
    loading: "検索中… (Searching…)",
    cancelled: "取消済み (Cancelled)",
  },
} as const;

// Search box for the sales list: suggestions pop up while typing. Choosing one opens its
// receipt; pressing Enter filters the list by what was typed.
export function SaleSearch({ lang, defaultValue }: { lang: Lang; defaultValue: string }) {
  const router = useRouter();
  const t = text[lang];

  return (
    <SearchCombobox<Suggestion>
      endpoint="/api/sales/suggest"
      name="q"
      label={t.label}
      placeholder={t.placeholder}
      defaultValue={defaultValue}
      emptyText={t.empty}
      loadingText={t.loading}
      onSelect={(item) => router.push(`/sales/${item.id}`)}
      renderItem={(item, query) => (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-mono text-sm font-semibold">
              <Highlight value={item.receiptNumber} query={query} />
              {item.status === "cancelled" ? (
                <span className="ml-2 font-sans text-xs font-semibold text-red-600">{t.cancelled}</span>
              ) : null}
            </p>
            <p className="truncate text-xs text-slate-500">
              {formatTokyoDateTime(item.createdAt)}
              {item.name ? <> · <Highlight value={item.name} query={query} /></> : null}
            </p>
          </div>
          <span className="shrink-0 text-sm font-semibold">{yen(item.total)}</span>
        </div>
      )}
    />
  );
}
