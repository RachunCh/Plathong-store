"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormStatus, SubmitButton, TextField } from "@/components/form-controls";
import { InfoTip } from "@/components/info-tip";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import {
  deleteCustomerGroup,
  saveCustomerGroup,
} from "@/server/customer-groups/actions";

export type CustomerGroupFormGroup = {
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
    cancel: "ยกเลิก (Cancel)",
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
    cancel: "キャンセル (Cancel)",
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
  group?: CustomerGroupFormGroup;
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveCustomerGroup, initialFormState);
  const [deleteState, deleteAction] = useActionState(deleteCustomerGroup, initialFormState);
  const blocked = Boolean(group && group.customerCount > 0);

  return (
    <div className="max-w-3xl space-y-5">
      <form action={formAction} className="space-y-5">
        {group ? <input type="hidden" name="id" value={group.id} /> : null}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <TextField
            key={`name-${state.values.name ?? ""}`}
            name="name"
            label={t.name}
            defaultValue={state.values.name ?? group?.name ?? ""}
            placeholder={t.placeholder}
            error={state.fieldErrors.name}
            required
            maxLength={60}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant={group ? "primary" : "success"} pendingLabel={t.pending}>
            {group ? t.save : t.add}
          </SubmitButton>
          <Link href="/customer-groups" className={buttonClasses("neutral")}>
            {t.cancel}
          </Link>
          <FormStatus state={state} />
        </div>
      </form>

      {group ? (
        <form
          action={deleteAction}
          onSubmit={(event) => {
            if (!window.confirm(t.confirm(group.name, group.priceCount))) {
              event.preventDefault();
            }
          }}
          className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5"
        >
          <input type="hidden" name="id" value={group.id} />
          <SubmitButton variant="danger" pendingLabel={t.deleting} disabled={blocked}>
            {t.delete}
          </SubmitButton>
          {blocked ? <InfoTip text={t.hasCustomers} /> : null}
          <FormStatus state={deleteState} />
        </form>
      ) : null}
    </div>
  );
}
