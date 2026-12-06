import type { Metadata } from "next";
import Link from "next/link";
import { InfoTip } from "@/components/info-tip";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { StatusBadge } from "@/components/status-badge";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listTaxRates } from "@/server/tax-rates/service";
import { DefaultRateRadio } from "./default-rate-radio";

export const metadata: Metadata = { title: "Tax Rates" };

const text = {
  th: {
    add: "+ เพิ่มอัตราภาษี (Add tax rate)",
    empty: "ยังไม่มีอัตราภาษี (No tax rates yet)",
    name: "ชื่อ (Name)",
    rate: "อัตรา (Rate)",
    products: "สินค้า (Products)",
    default: "ค่าเริ่มต้น (Default)",
    infoDefault: "สินค้าใหม่จะเริ่มต้นด้วยอัตราภาษีนี้ (เลือกได้เพียงหนึ่งอัตรา และต้องเปิดใช้งานอยู่) เปลี่ยนอัตราของสินค้าแต่ละรายการได้ตามปกติ (New products start with this rate. Only one can be the default and it must be active. Each product's rate can still be changed)",
    status: "สถานะ (Status)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    edit: "แก้ไข (Edit)",
    created: "เพิ่มอัตราภาษีแล้ว (Tax rate added)",
    updated: "บันทึกอัตราภาษีแล้ว (Tax rate saved)",
  },
  ja: {
    add: "+ 税率を追加 (Add tax rate)",
    empty: "税率はまだありません (No tax rates yet)",
    name: "名前 (Name)",
    rate: "税率 (Rate)",
    products: "商品 (Products)",
    default: "デフォルト (Default)",
    infoDefault: "新しい商品はこの税率で始まります（1つだけ選べ、有効である必要があります）。商品ごとの税率は通常どおり変更できます (New products start with this rate. Only one can be the default and it must be active. Each product's rate can still be changed)",
    status: "状態 (Status)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    edit: "編集 (Edit)",
    created: "税率を追加しました (Tax rate added)",
    updated: "税率を保存しました (Tax rate saved)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;

export default async function TaxRatesPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "tax.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const rates = await listTaxRates();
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
        <Link href="/tax-rates/new" className={buttonClasses("success")}>{t.add}</Link>
      </div>

      {rates.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[38rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t.name}</th>
                <th className="px-3 py-3 text-right">{t.rate}</th>
                <th className="px-3 py-3 text-right">{t.products}</th>
                <th className="px-3 py-3 text-center">
                  <span className="inline-flex items-center gap-1.5">
                    {t.default}
                    <InfoTip text={t.infoDefault} />
                  </span>
                </th>
                <th className="px-3 py-3">{t.status}</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rates.map((rate) => (
                <tr
                  key={`${rate.id}-${rate.isDefault}-${rate.isActive}`}
                  className={rate.isActive ? "" : "bg-slate-50 text-slate-400"}
                >
                  <td className="px-4 py-2">
                    <p className="font-semibold">{lang === "th" ? rate.nameTh : rate.nameJa}</p>
                    <p className="text-xs text-slate-500">{lang === "th" ? rate.nameJa : rate.nameTh}</p>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{Number(rate.ratePercentage)}%</td>
                  <td className="px-3 py-2 text-right">{rate.productCount}</td>
                  <td className="px-3 py-2">
                    <DefaultRateRadio
                      lang={lang}
                      rateId={rate.id}
                      isDefault={rate.isDefault}
                      isActive={rate.isActive}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge active={rate.isActive} labels={{ active: t.active, inactive: t.inactive }} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Link href={`/tax-rates/${rate.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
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
