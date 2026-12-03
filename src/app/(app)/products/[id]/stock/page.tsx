import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { InfoTip } from "@/components/info-tip";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { ZoomableImage } from "@/components/zoomable-image";
import { hasPermission, requireUser } from "@/server/auth/session";
import {
  MOVEMENTS_PAGE_SIZE,
  getStockProduct,
  listMovements,
} from "@/server/stock/service";
import { StockForm } from "./stock-form";

export const metadata: Metadata = { title: "Stock" };

const text = {
  th: {
    back: "← กลับไปรายการสินค้า (Back to products)",
    edit: "แก้ไขสินค้า (Edit product)",
    current: "สต็อกปัจจุบัน (Current stock)",
    alert: "แจ้งเตือนเมื่อเหลือ (Low-stock alert at)",
    low: "ใกล้หมด (Low)",
    out: "หมด (Out)",
    update: "บันทึกสต็อก (Update stock)",
    history: "ประวัติสต็อก (Stock history)",
    infoHistory:
      "ประวัติแก้ไข/ลบไม่ได้ หากผิดพลาดให้บันทึกรายการใหม่เพื่อแก้ไข (History can't be edited or deleted; fix a mistake by recording a new entry)",
    empty: "ยังไม่มีประวัติ (No history yet)",
    date: "วันที่ (Date)",
    reason: "ประเภท (Type)",
    change: "เปลี่ยนแปลง (Change)",
    after: "คงเหลือ (After)",
    note: "หมายเหตุ (Note)",
    by: "โดย (By)",
    reasons: {
      stock_in: "รับเข้า (Stock in)",
      adjustment: "ปรับสต็อก (Adjustment)",
      sale: "ขาย (Sale)",
      return: "รับคืน (Return)",
    },
    prev: "← ก่อนหน้า (Previous)",
    next: "ถัดไป (Next) →",
    photoView: "ดูรูปขนาดเต็ม (View photo)",
    photoClose: "ปิด (Close)",
  },
  ja: {
    back: "← 商品一覧へ (Back to products)",
    edit: "商品を編集 (Edit product)",
    current: "現在の在庫 (Current stock)",
    alert: "在庫僅少の通知数量 (Low-stock alert at)",
    low: "僅少 (Low)",
    out: "なし (Out)",
    update: "在庫を更新 (Update stock)",
    history: "在庫履歴 (Stock history)",
    infoHistory:
      "履歴は編集・削除できません。間違えた場合は新しい記録で訂正します (History can't be edited or deleted; fix a mistake by recording a new entry)",
    empty: "履歴はまだありません (No history yet)",
    date: "日時 (Date)",
    reason: "種別 (Type)",
    change: "増減 (Change)",
    after: "残数 (After)",
    note: "メモ (Note)",
    by: "担当 (By)",
    reasons: {
      stock_in: "入庫 (Stock in)",
      adjustment: "在庫調整 (Adjustment)",
      sale: "販売 (Sale)",
      return: "返品 (Return)",
    },
    prev: "← 前へ (Previous)",
    next: "次へ (Next) →",
    photoView: "写真を拡大 (View photo)",
    photoClose: "閉じる (Close)",
  },
} as const;

// Shop time, so the history reads the same wherever the server runs.
const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
  dateStyle: "short",
  timeStyle: "short",
});

type Params = Record<string, string | string[] | undefined>;

export default async function StockPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.view")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const pageValue = (await searchParams).page;
  const page = Math.max(
    1,
    Math.min(10000, Number.parseInt(String(Array.isArray(pageValue) ? pageValue[0] : pageValue ?? ""), 10) || 1),
  );

  const [product, history] = await Promise.all([
    getStockProduct(id),
    listMovements(id, page),
  ]);
  if (!product) notFound();

  const t = text[lang];
  const canAdjust = hasPermission(user, "inventory.adjust");
  const canEdit = hasPermission(user, "product.manage");
  const pages = Math.max(1, Math.ceil(history.total / MOVEMENTS_PAGE_SIZE));
  const out = product.stockQuantity === 0;
  const low = !out && product.stockQuantity <= product.lowStockThreshold;
  const primary = lang === "th" ? product.nameTh : product.nameJa;
  const secondary = lang === "th" ? product.nameJa : product.nameTh;
  const reasonLabel = (reason: string) =>
    t.reasons[reason as keyof typeof t.reasons] ?? reason;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/products" className={buttonClasses("neutral")}>{t.back}</Link>
        {canEdit ? (
          <Link href={`/products/${product.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
        ) : null}
      </div>

      <section className="flex flex-wrap items-center gap-5 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-slate-100">
          {product.imageUrl ? (
            <ZoomableImage
              src={product.imageUrl}
              labels={{ view: t.photoView, close: t.photoClose }}
              className="size-full"
            />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-xs text-slate-500">{product.sku}</p>
          <p className="text-lg font-bold">{primary}</p>
          <p className="text-sm text-slate-500">{secondary}</p>
        </div>
        <div className="flex gap-6">
          <div>
            <p className="text-xs font-semibold text-slate-500">{t.current}</p>
            <p className="flex items-center gap-2 text-3xl font-bold">
              {product.stockQuantity}
              {out ? (
                <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{t.out}</span>
              ) : low ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">{t.low}</span>
              ) : null}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-500">{t.alert}</p>
            <p className="text-3xl font-bold text-slate-400">{product.lowStockThreshold}</p>
          </div>
        </div>
      </section>

      {canAdjust ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-bold">{t.update}</h2>
          <StockForm lang={lang} productId={product.id} />
        </section>
      ) : null}

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 px-5 pt-5">
          <h2 className="font-bold">{t.history}</h2>
          <InfoTip text={t.infoHistory} />
        </div>
        {history.rows.length === 0 ? (
          <p className="p-5 text-sm text-slate-500">{t.empty}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="border-y border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2">{t.date}</th>
                  <th className="px-3 py-2">{t.reason}</th>
                  <th className="px-3 py-2 text-right">{t.change}</th>
                  <th className="px-3 py-2 text-right">{t.after}</th>
                  <th className="px-3 py-2">{t.note}</th>
                  <th className="px-3 py-2">{t.by}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-5 py-2">{dateFormat.format(new Date(row.createdAt))}</td>
                    <td className="px-3 py-2">{reasonLabel(row.reason)}</td>
                    <td className={`px-3 py-2 text-right font-semibold ${row.quantityChange > 0 ? "text-emerald-700" : "text-red-600"}`}>
                      {row.quantityChange > 0 ? "+" : ""}
                      {row.quantityChange}
                    </td>
                    <td className="px-3 py-2 text-right">{row.quantityAfter}</td>
                    <td className="px-3 py-2">{row.note ?? "—"}</td>
                    <td className="px-3 py-2">{row.createdByName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 ? (
          <nav className="flex items-center justify-between p-5 text-sm" aria-label="Pages">
            {page > 1 ? (
              <Link href={`/products/${product.id}/stock?page=${page - 1}`} className={buttonClasses("neutral")}>{t.prev}</Link>
            ) : <span />}
            <span className="text-slate-500">{page} / {pages}</span>
            {page < pages ? (
              <Link href={`/products/${product.id}/stock?page=${page + 1}`} className={buttonClasses("neutral")}>{t.next}</Link>
            ) : <span />}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
