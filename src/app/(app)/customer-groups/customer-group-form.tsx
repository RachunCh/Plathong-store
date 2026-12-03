"use client";

import { useActionState } from "react";
import { FormStatus, SubmitButton, TextField } from "@/components/form-controls";
import { InfoTip } from "@/components/info-tip";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import {
  deleteCustomerGroup,
  saveCustomerGroup,
} from "@/server/customer-groups/actions";

export type CustomerGroupView = {
  id: string;
  name: string;
  customerCount: number;
  priceCount: number;
};

// The user's language first; English is always the second language.
const text = {
  th: {
    name: "ชื่อกลุ่ม (Group name)",
    placeholder: "เช่น สมาชิก, VIP, ขายส่ง (e.g. Member, VIP, Wholesale)",
    save: "บันทึก (Save)",
    add: "เพิ่มกลุ่ม (Add group)",
    pending: "กำลังบันทึก… (Saving…)",
    delete: "ลบ (Delete)",
    deleting: "กำลังลบ… (Deleting…)",
    hasCustomers:
      "ย้ายลูกค้าออกจากกลุ่มก่อนจึงจะลบได้ (Move customers out before deleting)",
    confirm: (name: string, prices: number) =>
      `ลบกลุ่ม "${name}" ?\nราคาพิเศษของกลุ่มนี้ ${prices} รายการจะถูกลบด้วย\n(Delete group "${name}"? Its ${prices} special prices will be removed too.)`,
  },
  ja: {
    name: "グループ名 (Group name)",
    placeholder: "例：会員、VIP、卸売 (e.g. Member, VIP, Wholesale)",
    save: "保存 (Save)",
    add: "グループを追加 (Add group)",
    pending: "保存中… (Saving…)",
    delete: "削除 (Delete)",
    deleting: "削除中… (Deleting…)",
    hasCustomers:
      "顧客を別のグループに移してから削除してください (Move customers out before deleting)",
    confirm: (name: string, prices: number) =>
      `グループ「${name}」を削除しますか？\nこのグループの特別価格${prices}件も削除されます。\n(Delete group "${name}"? Its ${prices} special prices will be removed too.)`,
  },
} as const;

export function CustomerGroupForm({
  lang,
  group,
}: {
  lang: Lang;
  group?: CustomerGroupView;
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveCustomerGroup, initialFormState);

  return (
    <form action={formAction} className="space-y-3">
      {group ? <input type="hidden" name="id" value={group.id} /> : null}
      <div className="flex flex-wrap items-start gap-3">
        <TextField
          key={`name-${state.values.name ?? ""}`}
          name="name"
          label={t.name}
          className="min-w-64 flex-1"
          defaultValue={state.values.name ?? group?.name}
          placeholder={group ? undefined : t.placeholder}
          error={state.fieldErrors.name}
          required
          maxLength={60}
        />
        <div className="pt-6">
          <SubmitButton pendingLabel={t.pending}>
            {group ? t.save : t.add}
          </SubmitButton>
        </div>
      </div>
      <FormStatus state={state} />
    </form>
  );
}

export function DeleteGroupForm({
  lang,
  group,
}: {
  lang: Lang;
  group: CustomerGroupView;
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(deleteCustomerGroup, initialFormState);
  const blocked = group.customerCount > 0;

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm(t.confirm(group.name, group.priceCount))) {
          event.preventDefault();
        }
      }}
      className="space-y-1"
    >
      <input type="hidden" name="id" value={group.id} />
      <div className="flex items-center gap-2">
        <SubmitButton variant="danger" pendingLabel={t.deleting} disabled={blocked}>
          {t.delete}
        </SubmitButton>
        {blocked ? <InfoTip text={t.hasCustomers} /> : null}
      </div>
      <FormStatus state={state} />
    </form>
  );
}
