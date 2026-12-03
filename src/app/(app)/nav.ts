import "server-only";

import type { PermissionCode } from "@/db/seed/access-data";
import type { NavItem } from "@/components/nav-links";
import { hasPermission, type CurrentUser } from "@/server/auth/session";

type NavDefinition = {
  href: string;
  th: string;
  ja: string;
  en: string;
  // Omit for items every signed-in user may see.
  permission?: PermissionCode;
  // false shows the item as "Soon" until its page exists.
  available: boolean;
  // Help text shown in the info icon next to the page title.
  info?: { th: string; ja: string; en: string };
};

const NAV: NavDefinition[] = [
  {
    href: "/dashboard",
    th: "ภาพรวม",
    ja: "ダッシュボード",
    en: "Dashboard",
    available: true,
    info: {
      th: "ระบบกำลังอยู่ระหว่างการพัฒนา โมดูลสินค้า สต็อก และการขายจะเพิ่มในภายหลัง",
      ja: "システムは開発中です。商品・在庫・販売モジュールは今後追加されます。",
      en: "The system is under development. Product, stock and sales modules will be added later.",
    },
  },
  { href: "/pos", th: "ขายหน้าร้าน", ja: "店頭販売", en: "POS", permission: "sale.create", available: false },
  { href: "/products", th: "สินค้าและสต็อก", ja: "商品・在庫", en: "Products & Stock", permission: "product.view", available: false },
  { href: "/customers", th: "ลูกค้า", ja: "顧客", en: "Customers", permission: "customer.view", available: false },
  {
    href: "/customer-groups",
    th: "กลุ่มลูกค้า",
    ja: "顧客グループ",
    en: "Customer Groups",
    permission: "customer_group.manage",
    available: true,
    info: {
      th: "สร้างกลุ่มลูกค้าได้ตามต้องการ แต่ละกลุ่มมีสิทธิพิเศษเพียงอย่างเดียวคือราคาพิเศษที่ตั้งไว้ในแต่ละสินค้า ลูกค้าหนึ่งคนอยู่ได้หนึ่งกลุ่ม ส่วนลูกค้าทั่วไป (ไม่มีโปรไฟล์) ใช้ราคามาตรฐาน",
      ja: "顧客グループは自由に作成できます。グループの特典は、商品ごとに設定する特別価格のみです。顧客は1つのグループに所属し、顧客登録のないゲストは標準価格になります。",
      en: "Create groups as you need. A group's only privilege is the special price set on each product. A customer belongs to one group; guests without a profile pay the standard price.",
    },
  },
  {
    href: "/tax-rates",
    th: "อัตราภาษี",
    ja: "税率",
    en: "Tax Rates",
    permission: "tax.manage",
    available: true,
    info: {
      th: "ราคาสินค้าทั้งหมดเป็นราคารวมภาษีแล้ว ระบบแยกภาษีออกจากราคาตามอัตราของสินค้าแต่ละชิ้น เมื่อมีสินค้าใช้อัตราใดอยู่ จะเปลี่ยนตัวเลขอัตรานั้นไม่ได้ ให้สร้างอัตราใหม่แทน",
      ja: "すべての商品価格は税込です。税額は商品ごとの税率で価格から算出されます。商品で使用中の税率は数値を変更できないため、新しい税率を作成してください。",
      en: "All prices are tax-included; tax is extracted per product's rate. A rate used by products can't change its percentage — create a new rate instead.",
    },
  },
  { href: "/users", th: "ผู้ใช้งาน", ja: "ユーザー", en: "Users", permission: "user.manage", available: false },
  { href: "/audit", th: "บันทึกการตรวจสอบ", ja: "監査ログ", en: "Audit Log", permission: "audit.view", available: false },
];

// Menu items are filtered by permission on the server, so restricted entries
// are never sent to the browser. Pages must still check permissions themselves.
export function getNavItems(user: CurrentUser): NavItem[] {
  return NAV.filter(
    (item) => !item.permission || hasPermission(user, item.permission),
  ).map((item) => ({
    href: item.href,
    label: user.preferredLanguage === "th" ? item.th : item.ja,
    labelEn: item.en,
    available: item.available,
    info: item.info
      ? { text: item.info[user.preferredLanguage], textEn: item.info.en }
      : undefined,
  }));
}
