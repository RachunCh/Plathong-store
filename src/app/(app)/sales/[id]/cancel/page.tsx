import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getCancelDetail } from "@/server/sales/cancel";
import { CancelForm } from "./cancel-form";

export const metadata: Metadata = { title: "Cancel sale" };

const text = {
  th: {
    already: "การขายนี้ถูกยกเลิกไปแล้ว (This sale is already cancelled)",
    shipped: "พัสดุนี้ส่งออกจากร้านแล้ว ยกเลิกไม่ได้ ถ้าพัสดุถูกตีกลับมาที่ร้าน ให้เปลี่ยนสถานะจัดส่งกลับเป็น 'เตรียมจัดส่ง' ก่อน (This parcel has left the shop. If it came back, set the delivery status back to Preparing first)",
    toShipping: "ไปหน้าจัดส่ง (Shipping)",
    back: "กลับ (Back)",
  },
  ja: {
    already: "この販売はすでに取り消されています (This sale is already cancelled)",
    shipped: "この荷物はすでに店から出ています。戻ってきた場合は、配送状況を「発送準備中」に戻してください (This parcel has left the shop. If it came back, set the delivery status back to Preparing first)",
    toShipping: "配送へ (Shipping)",
    back: "戻る (Back)",
  },
} as const;

export default async function CancelSalePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "sale.cancel")) return <NoAccess lang={lang} />;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const sale = await getCancelDetail(id);
  if (!sale) notFound();
  const t = text[lang];

  const blocked =
    sale.status === "cancelled" ? t.already : sale.isDelivery && sale.deliveryStatus !== "preparing" ? t.shipped : null;
  if (blocked) {
    return (
      <div className="max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6" data-testid="cancel-blocked">
        <p className="font-semibold">{blocked}</p>
        <div className="flex flex-wrap gap-3">
          {sale.status === "completed" && hasPermission(user, "sale.create") ? (
            <Link href={`/sales/${sale.id}/shipping`} className={buttonClasses("search")}>{t.toShipping}</Link>
          ) : null}
          <Link href={`/sales/${sale.id}`} className={buttonClasses("neutral")}>{t.back}</Link>
        </div>
      </div>
    );
  }

  return (
    <CancelForm
      lang={lang}
      sale={{
        id: sale.id,
        receiptNumber: sale.receiptNumber,
        total: sale.total,
        items: sale.items.map((item) => ({
          id: item.id,
          sku: item.sku,
          name: lang === "th" ? item.nameTh : item.nameJa,
          quantity: item.quantity,
          soldByWeight: item.soldByWeight,
        })),
      }}
    />
  );
}
