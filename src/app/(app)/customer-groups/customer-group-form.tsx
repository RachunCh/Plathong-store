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

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
      aria-hidden="true"
    >
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </svg>
  );
}

// Add form: the name field and the Add button share one line.
export function CustomerGroupForm({ lang }: { lang: Lang }) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveCustomerGroup, initialFormState);

  return (
    <form action={formAction} className="space-y-2">
      <div className="flex items-start gap-2">
        <TextField
          key={`name-${state.values.name ?? ""}`}
          name="name"
          label={t.name}
          className="min-w-0 flex-1"
          defaultValue={state.values.name}
          placeholder={t.placeholder}
          error={state.fieldErrors.name}
          required
          maxLength={60}
        />
        <SubmitButton pendingLabel={t.pending} className="mt-6">
          {t.add}
        </SubmitButton>
      </div>
      <FormStatus state={state} />
    </form>
  );
}

// One existing group: the name field, Save and Delete share one line.
export function CustomerGroupRow({
  lang,
  group,
  summary,
}: {
  lang: Lang;
  group: CustomerGroupView;
  summary: string;
}) {
  const t = text[lang];
  const [saveState, saveAction] = useActionState(saveCustomerGroup, initialFormState);
  const [deleteState, deleteAction] = useActionState(deleteCustomerGroup, initialFormState);
  const blocked = group.customerCount > 0;

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <form action={saveAction} className="flex min-w-0 flex-1 items-start gap-2">
          <input type="hidden" name="id" value={group.id} />
          <TextField
            key={`name-${saveState.values.name ?? ""}`}
            name="name"
            label={t.name}
            className="min-w-0 flex-1"
            defaultValue={saveState.values.name ?? group.name}
            error={saveState.fieldErrors.name}
            required
            maxLength={60}
          />
          <SubmitButton pendingLabel={t.pending} className="mt-6">
            {t.save}
          </SubmitButton>
        </form>

        <form
          action={deleteAction}
          onSubmit={(event) => {
            if (!window.confirm(t.confirm(group.name, group.priceCount))) {
              event.preventDefault();
            }
          }}
          className="mt-6 flex items-center gap-2"
        >
          <input type="hidden" name="id" value={group.id} />
          <SubmitButton
            variant="icon-danger"
            ariaLabel={t.delete}
            pendingLabel={t.deleting}
            disabled={blocked}
          >
            <TrashIcon />
          </SubmitButton>
          {blocked ? <InfoTip text={t.hasCustomers} /> : null}
        </form>
      </div>

      <p className="text-xs text-slate-500">{summary}</p>
      <FormStatus state={deleteState.message ? deleteState : saveState} />
    </div>
  );
}
