import "server-only";

import type { Lang } from "@/lib/language";

// The link opens a page with a Continue button (so mail scanners that open links
// can't use up the one-time token), then the set-password page.
export function passwordLinkUrl(baseUrl: string, token: string): string {
  return `${baseUrl}/reset-password/confirm?token_hash=${encodeURIComponent(token)}&type=recovery`;
}

// The user's language first, English always second.
export function passwordLinkEmail(args: {
  kind: "welcome" | "reset";
  lang: Lang;
  name: string;
  link: string;
}) {
  const { kind, lang, name, link } = args;
  const welcome = kind === "welcome";

  const th = welcome
    ? [
        `สวัสดีคุณ ${name}`,
        "",
        "บัญชีสำหรับระบบจัดการร้าน Plathong Asian Food ของคุณถูกสร้างแล้ว",
        "กรุณากดลิงก์ด้านล่างเพื่อตั้งรหัสผ่านของคุณเอง:",
      ]
    : [
        `สวัสดีคุณ ${name}`,
        "",
        "เราได้รับคำขอตั้งรหัสผ่านใหม่สำหรับบัญชี Plathong Asian Food ของคุณ",
        "กรุณากดลิงก์ด้านล่างเพื่อตั้งรหัสผ่านใหม่:",
      ];
  const thEnd = [
    "",
    "ลิงก์ใช้ได้ครั้งเดียวและมีเวลาจำกัด หากหมดอายุ ให้กด \"ลืมรหัสผ่าน?\" ที่หน้าเข้าสู่ระบบเพื่อขอลิงก์ใหม่",
    welcome ? "" : "หากคุณไม่ได้เป็นผู้ขอ ไม่ต้องทำอะไร รหัสผ่านของคุณจะไม่เปลี่ยน",
  ];

  const ja = welcome
    ? [
        `${name} 様`,
        "",
        "Plathong Asian Food の店舗管理システムのアカウントを作成しました。",
        "下のリンクからご自身のパスワードを設定してください:",
      ]
    : [
        `${name} 様`,
        "",
        "Plathong Asian Food のアカウントのパスワード再設定のリクエストを受け付けました。",
        "下のリンクから新しいパスワードを設定してください:",
      ];
  const jaEnd = [
    "",
    "リンクは一度だけ使え、有効期限があります。期限が切れた場合は、ログイン画面の「パスワードをお忘れですか？」から新しいリンクをリクエストしてください。",
    welcome ? "" : "心当たりがない場合は、何もする必要はありません。パスワードは変更されません。",
  ];

  const en = welcome
    ? [
        `Hello ${name},`,
        "",
        "Your account for the Plathong Asian Food store system has been created.",
        "Use the link below to set your own password:",
      ]
    : [
        `Hello ${name},`,
        "",
        "We received a request to set a new password for your Plathong Asian Food account.",
        "Use the link below to set a new password:",
      ];
  const enEnd = [
    "",
    "The link works once and for a limited time. If it has expired, use \"Forgot password?\" on the login page to get a new one.",
    welcome ? "" : "If you didn't ask for this, ignore this email; your password will not change.",
  ];

  const primary = lang === "ja" ? { head: ja, end: jaEnd } : { head: th, end: thEnd };
  const subjectLocal =
    lang === "ja"
      ? welcome
        ? "アカウントを作成しました — パスワードを設定してください"
        : "パスワードの再設定"
      : welcome
        ? "บัญชีของคุณพร้อมใช้งาน — กรุณาตั้งรหัสผ่าน"
        : "ตั้งรหัสผ่านใหม่";
  const subjectEn = welcome ? "Set your password" : "Reset your password";

  return {
    subject: `【Plathong Asian Food】${subjectLocal} (${subjectEn})`,
    text: [
      ...primary.head,
      link,
      ...primary.end,
      "",
      "----------",
      "",
      ...en,
      link,
      ...enEnd,
    ]
      .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
      .join("\n"),
  };
}
