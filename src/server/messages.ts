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
  duplicate_sku: {
    th: "มีรหัสสินค้า (SKU) นี้อยู่แล้ว",
    ja: "このSKUはすでに登録されています",
    en: "This SKU already exists",
  },
  duplicate_barcode: {
    th: "มีบาร์โค้ดนี้อยู่แล้ว",
    ja: "このバーコードはすでに登録されています",
    en: "This barcode already exists",
  },
  invalid_sku: {
    th: "SKU ห้ามมีช่องว่าง (ใช้ตัวอักษร ตัวเลข - _ . /)",
    ja: "SKUに空白は使えません（英数字と - _ . /）",
    en: "SKU can't contain spaces (letters, numbers and - _ . / only)",
  },
  invalid_barcode: {
    th: "บาร์โค้ดใช้ได้เฉพาะตัวอักษรและตัวเลข",
    ja: "バーコードは英数字のみ使用できます",
    en: "Barcode can contain letters and numbers only",
  },
  invalid_price: {
    th: "ราคาต้องเป็นเยนเต็มหน่วย และมากกว่า ¥0",
    ja: "価格は0円より大きい整数で入力してください",
    en: "Price must be a whole yen amount above ¥0",
  },
  invalid_quantity: {
    th: "จำนวนต้องเป็นเลขจำนวนเต็ม 0 ขึ้นไป",
    ja: "数量は0以上の整数で入力してください",
    en: "Quantity must be a whole number, 0 or more",
  },
  invalid_image: {
    th: "รูปภาพต้องเป็นไฟล์ JPG, PNG หรือ WebP",
    ja: "画像はJPG・PNG・WebPのみ使用できます",
    en: "The photo must be a JPG, PNG or WebP file",
  },
  image_too_large: {
    th: "รูปภาพใหญ่เกิน 2 MB",
    ja: "画像のサイズが2MBを超えています",
    en: "The photo is larger than 2 MB",
  },
  image_upload_failed: {
    th: "อัปโหลดรูปภาพไม่สำเร็จ กรุณาลองใหม่",
    ja: "画像のアップロードに失敗しました。もう一度お試しください",
    en: "Photo upload failed. Please try again.",
  },
  reset_requested: {
    th: "ถ้าอีเมลนี้มีบัญชีอยู่ ระบบได้ส่งลิงก์ตั้งรหัสผ่านใหม่แล้ว กรุณาตรวจสอบกล่องจดหมาย (รวมถึงจดหมายขยะ) ลิงก์ใช้ได้ในเวลาจำกัด",
    ja: "このメールアドレスのアカウントがある場合、パスワード再設定のリンクを送信しました。受信トレイ（迷惑メールも）をご確認ください。リンクの有効期限は限られています",
    en: "If this email has an account, we've sent a link to set a new password. Check your inbox (and spam). The link is valid for a limited time.",
  },
  reset_rate_limited: {
    th: "ขอลิงก์บ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่",
    ja: "リクエストが多すぎます。しばらくしてからもう一度お試しください",
    en: "Too many requests. Please wait a moment and try again.",
  },
  reset_link_invalid: {
    th: "ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอลิงก์ใหม่",
    ja: "リンクが無効、または期限切れです。新しいリンクをリクエストしてください",
    en: "This link is invalid or has expired. Please request a new one.",
  },
  password_same: {
    th: "รหัสผ่านใหม่ต้องไม่เหมือนรหัสผ่านเดิม",
    ja: "新しいパスワードは現在のパスワードと異なるものにしてください",
    en: "The new password must be different from the old one",
  },
  password_changed: {
    th: "เปลี่ยนรหัสผ่านเรียบร้อยแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่",
    ja: "パスワードを変更しました。新しいパスワードでログインしてください",
    en: "Your password has been changed. Please log in with the new password.",
  },
  invalid_email: {
    th: "อีเมลไม่ถูกต้อง",
    ja: "メールアドレスが正しくありません",
    en: "Invalid email address",
  },
  duplicate_email: {
    th: "มีบัญชีที่ใช้อีเมลนี้อยู่แล้ว",
    ja: "このメールアドレスのアカウントはすでに存在します",
    en: "An account with this email already exists",
  },
  password_too_short: {
    th: "รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร",
    ja: "パスワードは12文字以上にしてください",
    en: "Password must be at least 12 characters",
  },
  password_mismatch: {
    th: "รหัสผ่านทั้งสองช่องไม่ตรงกัน",
    ja: "パスワードが一致しません",
    en: "The two passwords don't match",
  },
  invalid_role: {
    th: "บทบาทที่เลือกไม่ถูกต้อง",
    ja: "選択した役割が正しくありません",
    en: "The selected role is not valid",
  },
  cannot_manage_user: {
    th: "คุณไม่มีสิทธิ์จัดการผู้ใช้นี้หรือกำหนดบทบาทนี้",
    ja: "このユーザーまたは役割を管理する権限がありません",
    en: "You can't manage this user or assign this role",
  },
  cannot_change_self: {
    th: "เปลี่ยนบทบาทหรือปิดใช้งานบัญชีของตัวเองไม่ได้",
    ja: "自分自身の役割変更や無効化はできません",
    en: "You can't change your own role or deactivate yourself",
  },
  last_owner: {
    th: "ต้องมีเจ้าของ (Owner) ที่ใช้งานอยู่อย่างน้อย 1 คน",
    ja: "有効なオーナーが最低1人必要です",
    en: "There must be at least one active Owner",
  },
  email_failed: {
    th: "ส่งอีเมลรหัสผ่านเริ่มต้นไม่สำเร็จ จึงยังไม่ได้สร้างบัญชี กรุณาตรวจสอบอีเมลและการตั้งค่าส่งอีเมล แล้วลองใหม่",
    ja: "初期パスワードのメール送信に失敗したため、アカウントは作成されていません。メールアドレスとメール送信設定を確認して、もう一度お試しください",
    en: "The initial-password email couldn't be sent, so the account was not created. Check the email address and mail settings, then try again.",
  },
  current_password_wrong: {
    th: "รหัสผ่านปัจจุบันไม่ถูกต้อง",
    ja: "現在のパスワードが正しくありません",
    en: "The current password is incorrect",
  },
  password_updated: {
    th: "เปลี่ยนรหัสผ่านแล้ว",
    ja: "パスワードを変更しました",
    en: "Password changed",
  },
  account_failed: {
    th: "ดำเนินการกับบัญชีไม่สำเร็จ กรุณาลองใหม่",
    ja: "アカウントの処理に失敗しました。もう一度お試しください",
    en: "The account change failed. Please try again.",
  },
  invalid_phone: {
    th: "เบอร์โทรไม่ถูกต้อง (ตัวเลข 8-15 หลัก เว้นวรรคหรือขีดได้)",
    ja: "電話番号が正しくありません（8〜15桁。スペースやハイフンは可）",
    en: "Invalid phone number (8-15 digits; spaces and hyphens are fine)",
  },
  duplicate_phone: {
    th: "มีลูกค้าใช้เบอร์โทรนี้อยู่แล้ว",
    ja: "この電話番号の顧客はすでに登録されています",
    en: "A customer with this phone number already exists",
  },
  invalid_group: {
    th: "กลุ่มลูกค้าที่เลือกไม่ถูกต้อง",
    ja: "選択した顧客グループが正しくありません",
    en: "The selected customer group is not valid",
  },
  invalid_stock_quantity: {
    th: "จำนวนต้องเป็นเลขจำนวนเต็ม 1 ขึ้นไป",
    ja: "数量は1以上の整数で入力してください",
    en: "Quantity must be a whole number, 1 or more",
  },
  stock_too_large: {
    th: "จำนวนสต็อกรวมมากเกินไป",
    ja: "在庫の合計数が大きすぎます",
    en: "The total stock would be too large",
  },
  note_required: {
    th: "กรุณาระบุเหตุผลในการปรับสต็อก",
    ja: "在庫調整の理由を入力してください",
    en: "Enter a reason for the adjustment",
  },
  same_quantity: {
    th: "จำนวนที่นับได้เท่ากับสต็อกปัจจุบัน ไม่มีอะไรต้องปรับ",
    ja: "数えた数量が現在の在庫と同じです。調整は不要です",
    en: "The counted quantity equals the current stock, so nothing to adjust",
  },
  stock_recorded: {
    th: "บันทึกการเคลื่อนไหวสต็อกแล้ว",
    ja: "在庫の動きを記録しました",
    en: "Stock movement recorded",
  },
  invalid_reference: {
    th: "หมวดหมู่หรืออัตราภาษีที่เลือกไม่ถูกต้อง",
    ja: "選択したカテゴリまたは税率が正しくありません",
    en: "The selected category or tax rate is not valid",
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
