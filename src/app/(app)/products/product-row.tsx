import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import { ZoomableImage } from "@/components/zoomable-image";
import type { Lang } from "@/lib/language";
import type { ProductRow as Row } from "@/server/products/service";

const text = {
  th: {
    manageStock: "สต็อก (Stock)",
    viewPhoto: "ดูรูปขนาดเต็ม (View photo)",
    closePhoto: "ปิด (Close)",
    low: "ต่ำ (Low)",
    out: "หมด (Out)",
    off: "ปิดขาย (Off)",
    weighed: "ขายตามน้ำหนัก ราคาต่อกก. (Sold by weight, price per kg)",
    edit: "แก้ไข (Edit)",
  },
  ja: {
    manageStock: "在庫 (Stock)",
    viewPhoto: "写真を拡大 (View photo)",
    closePhoto: "閉じる (Close)",
    low: "僅少 (Low)",
    out: "なし (Out)",
    off: "停止 (Off)",
    weighed: "量り売り・1kgあたりの価格 (Sold by weight, price per kg)",
    edit: "編集 (Edit)",
  },
} as const;

export function ProductTableRow({ row, lang, canEdit }: { row: Row; lang: Lang; canEdit: boolean }) {
  const t = text[lang];
  const primary = lang === "th" ? row.nameTh : row.nameJa;
  const secondary = lang === "th" ? row.nameJa : row.nameTh;
  const category = lang === "th" ? row.categoryNameTh : row.categoryNameJa;
  const out = row.stockQuantity === 0;
  const low = !out && row.stockQuantity <= row.lowStockThreshold;
  return (
    <tr className={row.isActive ? "" : "bg-slate-50 text-slate-400"}>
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
      <td className="px-3 py-2 text-right font-semibold">
        ¥{row.standardPrice.toLocaleString("ja-JP")}
        {row.soldByWeight ? (
          <span title={t.weighed} data-testid="per-kg" className="ml-0.5 text-xs font-semibold text-emerald-700">/kg</span>
        ) : null}
      </td>
      <td className="px-3 py-2 text-right">
        <Link href={`/products/${row.id}/stock`} title={t.manageStock} className="font-semibold underline decoration-dotted underline-offset-4 hover:decoration-solid">
          {row.stockQuantity}
        </Link>
        {row.soldByWeight ? <span className="ml-0.5 text-xs text-slate-500">kg</span> : null}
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
}
