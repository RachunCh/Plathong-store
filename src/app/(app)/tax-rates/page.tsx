import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/page-chrome";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listTaxRates } from "@/server/tax-rates/service";
import { TaxRateForm } from "./tax-rate-form";

export const metadata: Metadata = { title: "Tax Rates" };

const text = {
  th: {
    title: "อัตราภาษี",
    description:
      "ราคาสินค้าทั้งหมดเป็นราคารวมภาษีแล้ว ระบบแยกภาษีออกจากราคาตามอัตราของสินค้าแต่ละชิ้น เมื่อมีสินค้าใช้อัตราใดอยู่ จะเปลี่ยนตัวเลขอัตรานั้นไม่ได้ ให้สร้างอัตราใหม่แทน",
    add: "เพิ่มอัตราภาษีใหม่ (Add a tax rate)",
    existing: "อัตราภาษีทั้งหมด (All tax rates)",
    inactive: "ปิดใช้งาน (Inactive)",
  },
  ja: {
    title: "税率",
    description:
      "すべての商品価格は税込です。税額は商品ごとの税率で価格から算出されます。商品で使用中の税率は数値を変更できないため、新しい税率を作成してください。",
    add: "税率を追加 (Add a tax rate)",
    existing: "登録済みの税率 (All tax rates)",
    inactive: "無効 (Inactive)",
  },
} as const;

const descriptionEn =
  "All prices are tax-included; tax is extracted per product's rate. A rate used by products can't change its percentage — create a new rate instead.";

export default async function TaxRatesPage() {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "tax.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const rates = await listTaxRates();

  return (
    <>
      <PageHeader
        title={t.title}
        titleEn="Tax Rates"
        description={`${t.description} ${descriptionEn}`}
      />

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
