import "server-only";

import { randomInt } from "node:crypto";
import type { Lang } from "@/lib/language";

// No look-alike characters (0/O, 1/l/I) so it can be typed from the email.
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const ALL = LETTERS + DIGITS;
const LENGTH = 16;

const pick = (chars: string) => chars[randomInt(chars.length)];

// 16 random characters with at least one letter and one digit.
export function generateInitialPassword(): string {
  const chars = [pick(LETTERS), pick(DIGITS)];
  while (chars.length < LENGTH) chars.push(pick(ALL));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

// The user's language first, English always second.
export function initialPasswordEmail(args: {
  lang: Lang;
  name: string;
  email: string;
  password: string;
  loginUrl: string;
}) {
  const { lang, name, email, password, loginUrl } = args;
  const th = [
    `สวัสดีคุณ ${name}`,
    "",
    "บัญชีสำหรับระบบจัดการร้าน Plathong Asian Food ของคุณถูกสร้างแล้ว",
    `เข้าสู่ระบบที่: ${loginUrl}`,
    `อีเมล: ${email}`,
    `รหัสผ่านเริ่มต้น: ${password}`,
    "",
    "เมื่อเข้าสู่ระบบครั้งแรก ระบบจะให้คุณตั้งรหัสผ่านของคุณเอง กรุณาอย่าแจกจ่ายรหัสผ่านนี้ และลบอีเมลนี้หลังเปลี่ยนรหัสผ่านแล้ว",
  ];
  const ja = [
    `${name} 様`,
    "",
    "Plathong Asian Food の店舗管理システムのアカウントを作成しました。",
    `ログイン: ${loginUrl}`,
    `メールアドレス: ${email}`,
    `初期パスワード: ${password}`,
    "",
    "初回ログイン時に、ご自身のパスワードを設定していただきます。このパスワードは他の人に共有せず、変更後はこのメールを削除してください。",
  ];
  const en = [
    `Hello ${name},`,
    "",
    "Your account for the Plathong Asian Food store system has been created.",
    `Log in: ${loginUrl}`,
    `Email: ${email}`,
    `Initial password: ${password}`,
    "",
    "On your first login you will be asked to choose your own password. Don't share this password, and delete this email once you have changed it.",
  ];
  const first = lang === "ja" ? ja : th;
  return {
    subject:
      lang === "ja"
        ? "【Plathong Asian Food】アカウントを作成しました (Your account is ready)"
        : "【Plathong Asian Food】บัญชีของคุณพร้อมใช้งาน (Your account is ready)",
    text: [...first, "", "----------", "", ...en].join("\n"),
  };
}
