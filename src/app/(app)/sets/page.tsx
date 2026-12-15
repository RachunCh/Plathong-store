import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { StatusBadge } from "@/components/status-badge";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listSets } from "@/server/sets/service";

export const metadata: Metadata = { title: "Product Sets" };

const text = {
  th: {
    add: "+ เพิ่มเซ็ต (Add set)",
    empty: "ยังไม่มีเซ็ตสินค้า (No sets yet)",
    created: "เพิ่มเซ็ตแล้ว (Set added)",
    updated: "บันทึกเซ็ตแล้ว (Set saved)",
    name: "ชื่อเซ็ต (Set name)",
    products: "สินค้า (Products)",
    price: "ราคาเซ็ต (Set price)",
    regular: "ราคาปกติรวม (Regular total)",
    status: "สถานะ (Status)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    edit: "แก้ไข (Edit)",
  },
  ja: {
    add: "+ セットを追加 (Add set)",
    empty: "セット商品はまだありません (No sets yet)",
    created: "セットを追加しました (Set added)",
    updated: "セットを保存しました (Set saved)",
    name: "セット名 (Set name)",
    products: "商品 (Products)",
    price: "セット価格 (Set price)",
    regular: "通常価格の合計 (Regular total)",
    status: "状態 (Status)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    edit: "編集 (Edit)",
  },
} as const;

const yen = (value: number) => `¥${value.toLocaleString("ja-JP")}`;

export default async function SetsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const sets = await listSets();
  const savedParam = (await searchParams).saved;
  const saved = Array.isArray(savedParam) ? savedParam[0] : savedParam;

  return (
    <div className="space-y-5">
      {saved === "created" || saved === "updated" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {saved === "created" ? t.created : t.updated}
        </p>
      ) : null}

      <div className="flex justify-end">
        <Link href="/sets/new" className={buttonClasses("success")}>{t.add}</Link>
      </div>

      {sets.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm" data-testid="sets-table">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t.name}</th>
                <th className="px-3 py-3 text-right">{t.products}</th>
                <th className="px-3 py-3 text-right">{t.price}</th>
                <th className="px-3 py-3 text-right">{t.regular}</th>
                <th className="px-3 py-3">{t.status}</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sets.map((set) => (
                <tr key={set.id} data-set={set.nameJa} className={set.isActive ? "" : "bg-slate-50 text-slate-400"}>
                  <td className="px-4 py-2">
                    <p className="font-semibold">{lang === "th" ? set.nameTh : set.nameJa}</p>
                    <p className="text-xs text-slate-500">{lang === "th" ? set.nameJa : set.nameTh}</p>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{set.itemCount}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{yen(set.setTotal)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-500">{yen(set.regularTotal)}</td>
                  <td className="px-3 py-2">
                    <StatusBadge active={set.isActive} labels={{ active: t.active, inactive: t.inactive }} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Link href={`/sets/${set.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
