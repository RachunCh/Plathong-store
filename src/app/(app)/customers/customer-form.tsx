"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  FormStatus,
  SelectField,
  StatusToggle,
  SubmitButton,
  TextField,
} from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveCustomer } from "@/server/customers/actions";

export type CustomerFormCustomer = {
  id: string;
  name: string;
  phone: string | null;
  customerGroupId: string;
  postalCode: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
};

const text = {
  th: {
    name: "ชื่อลูกค้า (Name)",
    phone: "เบอร์โทร (Phone)",
    group: "กลุ่มลูกค้า (Customer group)",
    postalCode: "รหัสไปรษณีย์ (Postal code)",
    address: "ที่อยู่จัดส่ง (Delivery address)",
    infoAddress: "ไม่บังคับ ใช้กรอกข้อมูลจัดส่งอัตโนมัติเมื่อขายแบบจัดส่งที่หน้าขาย รหัสไปรษณีย์ 7 หลัก เช่น 290-0051 (Optional; fills in the register when a delivery is chosen. Postal code is 7 digits, e.g. 290-0051)",
    note: "บันทึก (Note)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    save: "บันทึก (Save)",
    add: "เพิ่มลูกค้า (Add customer)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    infoPhone: "ไม่บังคับ ใช้ค้นหาลูกค้าที่หน้าร้าน ซ้ำกันไม่ได้ เว้นวรรคหรือขีดได้ (Optional; used to find the customer at the register. Must be unique; spaces and hyphens are fine)",
    infoGroup: "ราคาพิเศษของกลุ่มนี้จะถูกใช้เมื่อลูกค้าซื้อสินค้า การเปลี่ยนกลุ่มมีผลกับการขายครั้งต่อไป (This group's special prices apply when the customer buys; a change affects future sales only)",
    infoActive: "ปิดการใช้งานแทนการลบ ลูกค้าที่ปิดจะไม่แสดงในคำแนะนำค้นหา (Deactivate instead of deleting; inactive customers don't show in search suggestions)",
  },
  ja: {
    name: "顧客名 (Name)",
    phone: "電話番号 (Phone)",
    group: "顧客グループ (Customer group)",
    postalCode: "郵便番号 (Postal code)",
    address: "配送先住所 (Delivery address)",
    infoAddress: "任意。レジで配送を選んだときに自動入力されます。郵便番号は7桁（例：290-0051） (Optional; fills in the register when a delivery is chosen. Postal code is 7 digits, e.g. 290-0051)",
    note: "メモ (Note)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    save: "保存 (Save)",
    add: "顧客を追加 (Add customer)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    infoPhone: "任意。レジでの顧客検索に使用します。重複できません。スペースやハイフンは可 (Optional; used to find the customer at the register. Must be unique; spaces and hyphens are fine)",
    infoGroup: "このグループの特別価格が購入時に適用されます。変更は以降の販売から有効です (This group's special prices apply when the customer buys; a change affects future sales only)",
    infoActive: "削除ではなく無効にします。無効な顧客は検索候補に表示されません (Deactivate instead of deleting; inactive customers don't show in search suggestions)",
  },
} as const;

export function CustomerForm({
  lang,
  customer,
  groups,
}: {
  lang: Lang;
  customer?: CustomerFormCustomer;
  groups: { id: string; name: string }[];
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveCustomer, initialFormState);

  // After an error the server sends back what was typed; remount the fields so
  // they show it (the form is otherwise reset after every submit).
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;

  return (
    <form action={formAction} className="max-w-3xl space-y-5">
      {customer ? <input type="hidden" name="id" value={customer.id} /> : null}

      <div key={fieldsKey} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <TextField
          name="name"
          label={t.name}
          autoComplete="off"
          maxLength={100}
          defaultValue={v("name", customer?.name ?? "")}
          error={state.fieldErrors.name}
          className="sm:col-span-2"
        />
        <TextField
          name="phone"
          label={t.phone}
          info={t.infoPhone}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          defaultValue={v("phone", customer?.phone ?? "")}
          error={state.fieldErrors.phone}
        />
        <SelectField
          name="customerGroupId"
          label={t.group}
          info={t.infoGroup}
          defaultValue={v("customerGroupId", customer?.customerGroupId ?? groups[0]?.id ?? "")}
          options={groups.map((group) => ({ value: group.id, label: group.name }))}
          error={state.fieldErrors.customerGroupId}
        />
        <TextField
          name="postalCode"
          label={t.postalCode}
          info={t.infoAddress}
          inputMode="numeric"
          autoComplete="off"
          defaultValue={v("postalCode", customer?.postalCode ?? "")}
          error={state.fieldErrors.postalCode}
        />
        <TextField
          name="address"
          label={t.address}
          autoComplete="off"
          maxLength={300}
          defaultValue={v("address", customer?.address ?? "")}
          error={state.fieldErrors.address}
        />
        <TextField
          name="note"
          label={t.note}
          autoComplete="off"
          maxLength={500}
          defaultValue={v("note", customer?.note ?? "")}
          error={state.fieldErrors.note}
          className="sm:col-span-2"
        />
        <div className="sm:col-span-2">
          <StatusToggle
            name="isActive"
            labels={{ active: t.active, inactive: t.inactive }}
            info={t.infoActive}
            defaultChecked={
              state.values.isActive !== undefined
                ? state.values.isActive === "on"
                : customer
                  ? customer.isActive
                  : true
            }
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant={customer ? "primary" : "success"} pendingLabel={t.pending}>
          {customer ? t.save : t.add}
        </SubmitButton>
        <Link href="/customers" className={buttonClasses("neutral")}>
          {t.cancel}
        </Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
