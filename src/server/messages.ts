import "server-only";

import type { Lang } from "@/lib/language";

type Message = { th: string; ja: string; en: string };

// The user's language (Thai or Japanese) first, English always second.
export const MESSAGES = {
  required: {
    th: "กรุณากรอกข้อมูล",
    ja: "入力してください",
    en: "This field is required",
  },
  too_long: {
    th: "ข้อความยาวเกินไป",
    ja: "文字数が多すぎます",
    en: "Too long",
  },
  invalid_rate: {
    th: "กรอกอัตราภาษี 0-100 (ทศนิยมไม่เกิน 2 ตำแหน่ง)",
    ja: "税率は0〜100（小数点以下2桁まで）で入力してください",
    en: "Enter a rate from 0 to 100 (up to 2 decimals)",
  },
  duplicate_rate: {
    th: "มีอัตราภาษีนี้อยู่แล้ว",
    ja: "この税率はすでに登録されています",
    en: "This tax rate already exists",
  },
  rate_locked: {
    th: "เปลี่ยนอัตราไม่ได้ เพราะมีสินค้าใช้งานอยู่ กรุณาสร้างอัตราใหม่",
    ja: "商品で使用中のため税率は変更できません。新しい税率を作成してください",
    en: "The rate can't be changed because products use it. Create a new rate instead.",
  },
  duplicate_name: {
    th: "มีชื่อนี้อยู่แล้ว",
    ja: "この名前はすでに存在します",
    en: "This name already exists",
  },
  has_customers: {
    th: "ลบไม่ได้ เพราะยังมีลูกค้าอยู่ในกลุ่มนี้",
    ja: "顧客が所属しているため削除できません",
    en: "Can't delete: customers still belong to this group",
  },
  not_found: {
    th: "ไม่พบข้อมูล (อาจถูกลบไปแล้ว)",
    ja: "データが見つかりません（削除された可能性があります）",
    en: "Not found (it may have been deleted)",
  },
  no_permission: {
    th: "คุณไม่มีสิทธิ์ดำเนินการนี้",
    ja: "この操作を行う権限がありません",
    en: "You don't have permission to do this",
  },
  invalid_input: {
    th: "ข้อมูลไม่ถูกต้อง",
    ja: "入力内容が正しくありません",
    en: "Invalid input",
  },
  saved: { th: "บันทึกแล้ว", ja: "保存しました", en: "Saved" },
  deleted: { th: "ลบแล้ว", ja: "削除しました", en: "Deleted" },
  unexpected: {
    th: "เกิดข้อผิดพลาด กรุณาลองใหม่",
    ja: "エラーが発生しました。もう一度お試しください",
    en: "Something went wrong. Please try again.",
  },
} as const satisfies Record<string, Message>;

export type MessageCode = keyof typeof MESSAGES;

export function text(lang: Lang, code: MessageCode): string {
  const message = MESSAGES[code];
  return `${message[lang]} (${message.en})`;
}

// Validation schemas use message codes as their error messages.
export function fieldErrorsFromIssues(
  issues: readonly { path: PropertyKey[]; message: string }[],
  lang: Lang,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "form");
    if (errors[field]) continue;
    const code = issue.message in MESSAGES ? issue.message : "invalid_input";
    errors[field] = text(lang, code as MessageCode);
  }
  return errors;
}
