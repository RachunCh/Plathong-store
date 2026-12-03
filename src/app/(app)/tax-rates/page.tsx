import type { Metadata } from "next";
import { NoAccess } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listTaxRates } from "@/server/tax-rates/service";
import { TaxRateForm } from "./tax-rate-form";

export const metadata: Metadata = { title: "Tax Rates" };

const text = {
  th: {
    add: "เพิ่มอัตราภาษีใหม่ (Add a tax rate)",
    existing: "อัตราภาษีทั้งหมด (All tax rates)",
    inactive: "ปิดใช้งาน (Inactive)",
  },
  ja: {
    add: "税率を追加 (Add a tax rate)",
    existing: "登録済みの税率 (All tax rates)",
    inactive: "無効 (Inactive)",
  },
} as const;

export default async function TaxRatesPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "tax.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const rates = await listTaxRates();

  return (
    <>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 font-bold">{t.add}</h2>
        <TaxRateForm lang={lang} />
      </section>

      <section className="mt-8">
        <h2 className="mb-3 font-bold">{t.existing}</h2>
        <ul className="space-y-3">
          {rates.map((rate) => (
            <li
              key={`${rate.id}-${rate.nameTh}-${rate.nameJa}-${rate.ratePercentage}-${rate.isActive}`}
              className={`rounded-2xl border bg-white p-5 ${
                rate.isActive ? "border-slate-200" : "border-slate-200 opacity-70"
              }`}
            >
              {!rate.isActive ? (
                <p className="mb-2 text-xs font-semibold text-slate-500">
                  {t.inactive}
                </p>
              ) : null}
              <TaxRateForm lang={lang} rate={rate} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
