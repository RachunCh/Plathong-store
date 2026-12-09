"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormStatus, SelectField, SubmitButton, TextField } from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveShipping } from "@/server/sales/shipping-actions";

export type ShippingFormSale = {
  id: string;
  receiptNumber: string;
  recipientName: string | null;
  postalCode: string | null;
  address: string | null;
  carrier: string;
  trackingNumber: string | null;
  deliveryStatus: string;
};

const text = {
  th: {
    receipt: "เลขที่ใบเสร็จ (Receipt no.)",
    shipTo: "ผู้รับ (Ship to)",
    carrier: "ขนส่ง (Carrier)",
    tracking: "เลขพัสดุ (Tracking number)",
    infoTracking: "ไม่บังคับ ตัวเลข ตัวอักษรอังกฤษ และขีดกลาง เว้นวรรคได้ (Optional; digits, letters and hyphens, spaces are fine)",
    status: "สถานะ (Status)",
    infoStatus: "เลือกส่งแล้ว เมื่อยื่นพัสดุให้ขนส่ง และถึงผู้รับแล้ว เมื่อส่งถึง ย้อนสถานะได้ถ้ากดผิด (Choose Shipped when the carrier has the parcel and Delivered once it arrived. You can go back if you made a mistake)",
    preparing: "เตรียมจัดส่ง (Preparing)",
    shipped: "ส่งแล้ว (Shipped)",
    delivered: "ถึงผู้รับแล้ว (Delivered)",
    yamato: "ยามาโตะ (Yamato)",
    sagawa: "ซากาวะ (Sagawa)",
    japan_post: "ไปรษณีย์ญี่ปุ่น (Japan Post)",
    other: "อื่น ๆ (Other)",
    save: "บันทึก (Save)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
  },
  ja: {
    receipt: "レシート番号 (Receipt no.)",
    shipTo: "お届け先 (Ship to)",
    carrier: "配送業者 (Carrier)",
    tracking: "お問い合わせ番号 (Tracking number)",
    infoTracking: "任意。数字・英字・ハイフン（スペース可） (Optional; digits, letters and hyphens, spaces are fine)",
    status: "配送状況 (Status)",
    infoStatus: "業者に荷物を渡したら「発送済み」、届いたら「配達完了」を選びます。間違えたら戻せます (Choose Shipped when the carrier has the parcel and Delivered once it arrived. You can go back if you made a mistake)",
    preparing: "発送準備中 (Preparing)",
    shipped: "発送済み (Shipped)",
    delivered: "配達完了 (Delivered)",
    yamato: "ヤマト運輸 (Yamato)",
    sagawa: "佐川急便 (Sagawa)",
    japan_post: "日本郵便 (Japan Post)",
    other: "その他 (Other)",
    save: "保存 (Save)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
  },
} as const;

export function ShippingForm({ lang, sale }: { lang: Lang; sale: ShippingFormSale }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveShipping, initialFormState);

  // After an error the server sends back what was typed; remount the fields to show it.
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;

  return (
    <form action={formAction} className="max-w-2xl space-y-5">
      <input type="hidden" name="id" value={sale.id} />

      <div className="space-y-1 rounded-2xl border border-slate-200 bg-white p-5 text-sm" data-testid="shipping-summary">
        <p>
          <span className="text-slate-500">{t.receipt}: </span>
          <span className="font-mono font-semibold">{sale.receiptNumber}</span>
        </p>
        <p>
          <span className="text-slate-500">{t.shipTo}: </span>
          <span className="font-semibold">{sale.recipientName}</span>
        </p>
        <p className="text-slate-600">〒{sale.postalCode} {sale.address}</p>
      </div>

      <div key={fieldsKey} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <SelectField
          name="carrier"
          label={t.carrier}
          defaultValue={v("carrier", sale.carrier)}
          options={(["yamato", "sagawa", "japan_post", "other"] as const).map((value) => ({ value, label: t[value] }))}
          error={state.fieldErrors.carrier}
        />
        <TextField
          name="trackingNumber"
          label={t.tracking}
          info={t.infoTracking}
          autoComplete="off"
          maxLength={100}
          defaultValue={v("trackingNumber", sale.trackingNumber ?? "")}
          error={state.fieldErrors.trackingNumber}
        />
        <SelectField
          name="deliveryStatus"
          label={t.status}
          info={t.infoStatus}
          defaultValue={v("deliveryStatus", sale.deliveryStatus)}
          options={(["preparing", "shipped", "delivered"] as const).map((value) => ({ value, label: t[value] }))}
          error={state.fieldErrors.deliveryStatus}
          className="sm:col-span-2"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel={t.pending}>{t.save}</SubmitButton>
        <Link href="/sales" className={buttonClasses("neutral")}>{t.cancel}</Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
