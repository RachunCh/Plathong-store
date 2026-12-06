import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getRefillSummary, listRefillItems } from "@/server/stock/alerts";

export const metadata: Metadata = {
  title: "Dashboard",
};

const LIST_SIZE = 8;

// The user's language (Thai or Japanese) comes first; English is always the
// second language.
const copy = {
  th: {
    hello: "สวัสดี",
    title: "ต้องเติมสต็อก (Needs refilling)",
    out: "หมด (Out)",
    low: "ใกล้หมด (Low)",
    fine: "สต็อกสินค้าเพียงพอ (Stock levels are fine)",
    stock: "คงเหลือ (Stock)",
    alert: "แจ้งเตือนที่ (Alert at)",
    open: "สต็อก (Stock)",
    all: "ดูทั้งหมด (View all) →",
    more: (n: number) => `และอีก ${n} รายการ (and ${n} more)`,
  },
  ja: {
    hello: "ようこそ",
    title: "補充が必要な商品 (Needs refilling)",
    out: "なし (Out)",
    low: "僅少 (Low)",
    fine: "在庫は十分です (Stock levels are fine)",
    stock: "在庫 (Stock)",
    alert: "通知数量 (Alert at)",
    open: "在庫 (Stock)",
    all: "すべて見る (View all) →",
    more: (n: number) => `ほか${n}件 (and ${n} more)`,
  },
} as const;

export default async function DashboardPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  const t = copy[lang];

  // Only people who can adjust stock (the ones who refill it) see this card.
  const canSeeStock = hasPermission(user, "inventory.adjust");
  const [summary, items] = canSeeStock
    ? await Promise.all([getRefillSummary(), listRefillItems(LIST_SIZE)])
    : [null, []];
  const total = summary ? summary.out + summary.low : 0;

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold">
        {t.hello} (Welcome), {user.displayName}
      </h2>

      {summary ? (
        <section className="max-w-3xl rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-3 px-5 pt-5">
            <h3 className="font-bold">{t.title}</h3>
            {summary.out > 0 ? (
              <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                {t.out} {summary.out}
              </span>
            ) : null}
            {summary.low > 0 ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                {t.low} {summary.low}
              </span>
            ) : null}
          </div>

          {total === 0 ? (
            <p className="px-5 py-5 text-sm font-semibold text-emerald-700">{t.fine}</p>
          ) : (
            <>
              <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                {items.map((item) => {
                  const out = item.stockQuantity === 0;
                  const primary = lang === "th" ? item.nameTh : item.nameJa;
                  const secondary = lang === "th" ? item.nameJa : item.nameTh;
                  return (
                    <li key={item.id} className="flex items-center gap-3 px-5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{primary}</p>
                        <p className="truncate text-xs text-slate-500">
                          <span className="font-mono">{item.sku}</span> · {secondary}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`text-lg font-bold ${out ? "text-red-600" : "text-amber-600"}`}>
                          {item.stockQuantity}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {t.alert} {item.lowStockThreshold}
                        </p>
                      </div>
                      <Link href={`/products/${item.id}/stock`} className={buttonClasses("primary")}>
                        {t.open}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-sm">
                <span className="text-slate-500">
                  {total > items.length ? t.more(total - items.length) : ""}
                </span>
                <Link href="/products?stock=refill" className={buttonClasses("search")}>
                  {t.all}
                </Link>
              </div>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}
