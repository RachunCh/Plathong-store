import type { Lang } from "@/lib/language";
import type { MovementRow as Row } from "@/server/stock/service";

const text = {
  th: {
    stock_in: "รับเข้า (Stock in)",
    adjustment: "ปรับสต็อก (Adjustment)",
    sale: "ขาย (Sale)",
    return: "รับคืน (Return)",
  },
  ja: {
    stock_in: "入庫 (Stock in)",
    adjustment: "在庫調整 (Adjustment)",
    sale: "販売 (Sale)",
    return: "返品 (Return)",
  },
} as const;

// Shop time, so the history reads the same wherever the server runs.
const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
  dateStyle: "short",
  timeStyle: "short",
});

export function MovementTableRow({ row, lang }: { row: Row; lang: Lang }) {
  const reasons: Record<string, string> = text[lang];
  return (
    <tr>
      <td className="whitespace-nowrap px-5 py-2">{dateFormat.format(new Date(row.createdAt))}</td>
      <td className="px-3 py-2">{reasons[row.reason] ?? row.reason}</td>
      <td className={`px-3 py-2 text-right font-semibold ${row.quantityChange > 0 ? "text-emerald-700" : "text-red-600"}`}>
        {row.quantityChange > 0 ? "+" : ""}
        {row.quantityChange}
      </td>
      <td className="px-3 py-2 text-right">{row.quantityAfter}</td>
      <td className="px-3 py-2">{row.note ?? "—"}</td>
      <td className="px-3 py-2">{row.createdByName ?? "—"}</td>
    </tr>
  );
}
