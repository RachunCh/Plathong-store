"use client";

import { useRouter } from "next/navigation";
import { Highlight, SearchCombobox } from "@/components/search-combobox";
import type { Lang } from "@/lib/language";

// Matches what /api/customers/suggest returns; nothing else is sent.
type Suggestion = {
  id: string;
  name: string;
  phone: string | null;
  groupName: string;
};

const text = {
  th: {
    label: "ค้นหาลูกค้า (Search customers)",
    placeholder: "พิมพ์ชื่อหรือเบอร์โทร (Type name or phone)",
    empty: "ไม่พบลูกค้า (No customers found)",
    loading: "กำลังค้นหา… (Searching…)",
  },
  ja: {
    label: "顧客を検索 (Search customers)",
    placeholder: "名前または電話番号 (Type name or phone)",
    empty: "顧客が見つかりません (No customers found)",
    loading: "検索中… (Searching…)",
  },
} as const;

// Search box for the customer list: suggestions pop up while typing. Choosing
// one opens the customer (or, without edit permission, filters the list to it);
// pressing Enter filters the list by what was typed.
export function CustomerSearch({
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
      endpoint="/api/customers/suggest"
      name="q"
      label={t.label}
      placeholder={t.placeholder}
      defaultValue={defaultValue}
      emptyText={t.empty}
      loadingText={t.loading}
      onSelect={(item) =>
        router.push(
          canEdit
            ? `/customers/${item.id}`
            : `/customers?q=${encodeURIComponent(item.phone ?? item.name)}`,
        )
      }
      renderItem={(item, query) => (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              <Highlight value={item.name} query={query} />
            </p>
            <p className="truncate text-xs text-slate-500">
              {item.phone ? <Highlight value={item.phone} query={query} /> : "—"}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
            {item.groupName}
          </span>
        </div>
      )}
    />
  );
}
