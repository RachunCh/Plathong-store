import Link from "next/link";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { type PresetKey, type ReportRange, presets, tokyoDay } from "@/server/reports/range";

const text = {
  th: {
    from: "ตั้งแต่วันที่ (From)",
    to: "ถึงวันที่ (To)",
    show: "แสดง (Show)",
    clamped: "ช่วงเวลายาวเกินไป แสดงเฉพาะ 366 วันสุดท้าย (The period was too long; showing its last 366 days)",
    jst: "เวลาญี่ปุ่น วันที่นับครบทั้งวัน (Japan time, whole days)",
    today: "วันนี้ (Today)",
    yesterday: "เมื่อวาน (Yesterday)",
    thisWeek: "สัปดาห์นี้ (This week)",
    thisMonth: "เดือนนี้ (This month)",
    lastMonth: "เดือนที่แล้ว (Last month)",
  },
  ja: {
    from: "開始日 (From)",
    to: "終了日 (To)",
    show: "表示 (Show)",
    clamped: "期間が長すぎるため、最後の366日分を表示しています (The period was too long; showing its last 366 days)",
    jst: "日本時間、日単位 (Japan time, whole days)",
    today: "今日 (Today)",
    yesterday: "昨日 (Yesterday)",
    thisWeek: "今週 (This week)",
    thisMonth: "今月 (This month)",
    lastMonth: "先月 (Last month)",
  },
} as const;

const KEYS: PresetKey[] = ["today", "yesterday", "thisWeek", "thisMonth", "lastMonth"];

// The period picker shared by the reports: two days and shortcuts, all plain links and a GET form.
export function RangeForm({ lang, basePath, range, clamped, extra = {} }: { lang: Lang; basePath: string; range: ReportRange; clamped: boolean; extra?: Record<string, string> }) {
  const t = text[lang];
  const shortcuts = presets(tokyoDay());
  // Other settings of the report (a chosen product, the sort order) are kept when the period changes.
  const kept = Object.entries(extra).map(([key, value]) => `&${key}=${encodeURIComponent(value)}`).join("");
  const field = "mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-accent focus:ring-4 focus:ring-accent/15";
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 print:hidden">
      <div className="flex flex-wrap gap-2" data-testid="presets">
        {KEYS.map((key) => {
          const preset = shortcuts[key];
          const active = preset.from === range.from && preset.to === range.to;
          return (
            <Link
              key={key}
              href={`${basePath}?from=${preset.from}&to=${preset.to}${kept}`}
              aria-current={active ? "true" : undefined}
              className={buttonClasses(active ? "search" : "neutral")}
            >
              {t[key]}
            </Link>
          );
        })}
      </div>
      <form method="get" className="flex flex-wrap items-end gap-3">
        {Object.entries(extra).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
        <div className="w-full sm:w-44">
          <label className="block text-sm font-semibold" htmlFor="from">{t.from}</label>
          <input id="from" name="from" type="date" defaultValue={range.from} className={field} />
        </div>
        <div className="w-full sm:w-44">
          <label className="block text-sm font-semibold" htmlFor="to">{t.to}</label>
          <input id="to" name="to" type="date" defaultValue={range.to} className={field} />
        </div>
        <div className="pb-1.5">
          <button type="submit" className={buttonClasses("search")}>{t.show}</button>
        </div>
        <p className="pb-2 text-xs text-slate-500">{t.jst}</p>
      </form>
      {clamped ? <p role="status" className="rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-800">{t.clamped}</p> : null}
    </div>
  );
}
