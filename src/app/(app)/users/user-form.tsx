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
import { saveUser } from "@/server/users/actions";

export type UserFormUser = {
  id: string;
  email: string | null;
  displayName: string;
  roleId: string;
  preferredLanguage: "th" | "ja";
  isActive: boolean;
};

export type UserFormRole = { id: string; code: string; label: string };

const text = {
  th: {
    email: "อีเมล (Email)",
    name: "ชื่อที่แสดง (Display name)",
    role: "บทบาท (Role)",
    language: "ภาษา (Language)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    save: "บันทึก (Save)",
    add: "เพิ่มผู้ใช้ (Add user)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    infoEmail: "ใช้เข้าสู่ระบบ ระบบจะสร้างรหัสผ่านเริ่มต้นและส่งไปที่อีเมลนี้ ผู้ใช้ต้องตั้งรหัสผ่านใหม่เองเมื่อเข้าสู่ระบบครั้งแรก เปลี่ยนอีเมลภายหลังไม่ได้ (Used to sign in. The system emails a generated initial password here; the user must choose their own at first login. The email can't be changed later)",
    infoRole: "เจ้าของ: ทุกอย่าง · ผู้ดูแล: ทุกอย่างยกเว้นบทบาท/ตั้งค่า · พนักงาน: ขายหน้าร้านและข้อมูลลูกค้า (Owner: everything · Admin: all but roles/settings · Staff: sales and customers)",
    infoSelf: "เปลี่ยนบทบาทหรือปิดใช้งานบัญชีของตัวเองไม่ได้ (You can't change your own role or deactivate yourself)",
    infoActive: "ปิดใช้งานแทนการลบ ผู้ใช้ที่ปิดจะเข้าสู่ระบบไม่ได้ทันที (Deactivate instead of deleting; they are signed out of access immediately)",
    languages: { th: "ไทย (Thai)", ja: "日本語 (Japanese)" },
  },
  ja: {
    email: "メールアドレス (Email)",
    name: "表示名 (Display name)",
    role: "役割 (Role)",
    language: "言語 (Language)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    save: "保存 (Save)",
    add: "ユーザーを追加 (Add user)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    infoEmail: "ログインに使用します。システムが初期パスワードを生成してこのアドレスに送信し、ユーザーは初回ログイン時にご自身のパスワードを設定します。後から変更できません (Used to sign in. The system emails a generated initial password here; the user must choose their own at first login. The email can't be changed later)",
    infoRole: "オーナー：すべて · 管理者：役割・設定以外すべて · スタッフ：販売と顧客 (Owner: everything · Admin: all but roles/settings · Staff: sales and customers)",
    infoSelf: "自分自身の役割変更や無効化はできません (You can't change your own role or deactivate yourself)",
    infoActive: "削除ではなく無効にします。無効なユーザーはすぐにアクセスできなくなります (Deactivate instead of deleting; access stops immediately)",
    languages: { th: "ไทย (Thai)", ja: "日本語 (Japanese)" },
  },
} as const;

export function UserForm({
  lang,
  user,
  roles,
  isSelf = false,
}: {
  lang: Lang;
  user?: UserFormUser;
  roles: UserFormRole[];
  // Your own account: role and status are locked.
  isSelf?: boolean;
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveUser, initialFormState);

  // After an error the server sends back what was typed (never the password);
  // remount the fields so they show it.
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;
  const roleValue = v("roleId", user?.roleId ?? roles.at(-1)?.id ?? "");

  return (
    <form action={formAction} className="max-w-3xl space-y-5">
      {user ? <input type="hidden" name="id" value={user.id} /> : null}

      <div key={fieldsKey} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        {user ? (
          <TextField
            name="emailShown"
            label={t.email}
            info={t.infoEmail}
            defaultValue={user.email ?? ""}
            readOnly
            tabIndex={-1}
            className="sm:col-span-2"
          />
        ) : (
          <TextField
            name="email"
            label={t.email}
            info={t.infoEmail}
            type="email"
            inputMode="email"
            autoComplete="off"
            defaultValue={v("email", "")}
            error={state.fieldErrors.email}
            className="sm:col-span-2"
          />
        )}
        <TextField
          name="displayName"
          label={t.name}
          autoComplete="off"
          maxLength={100}
          defaultValue={v("displayName", user?.displayName ?? "")}
          error={state.fieldErrors.displayName}
        />
        <SelectField
          name="preferredLanguage"
          label={t.language}
          defaultValue={v("preferredLanguage", user?.preferredLanguage ?? "th")}
          options={[
            { value: "th", label: t.languages.th },
            { value: "ja", label: t.languages.ja },
          ]}
          error={state.fieldErrors.preferredLanguage}
        />
        {isSelf ? (
          <TextField
            name="roleShown"
            label={t.role}
            info={t.infoSelf}
            defaultValue={roles.find((role) => role.id === user?.roleId)?.label ?? ""}
            readOnly
            tabIndex={-1}
          />
        ) : (
          <SelectField
            name="roleId"
            label={t.role}
            info={t.infoRole}
            defaultValue={roleValue}
            options={roles.map((role) => ({ value: role.id, label: role.label }))}
            error={state.fieldErrors.roleId}
          />
        )}
        {user && !isSelf ? (
          <div className="sm:col-span-2">
            <StatusToggle
              name="isActive"
              labels={{ active: t.active, inactive: t.inactive }}
              info={t.infoActive}
              defaultChecked={
                state.values.isActive !== undefined
                  ? state.values.isActive === "on"
                  : user.isActive
              }
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant={user ? "primary" : "success"} pendingLabel={t.pending}>
          {user ? t.save : t.add}
        </SubmitButton>
        <Link href="/users" className={buttonClasses("neutral")}>
          {t.cancel}
        </Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
