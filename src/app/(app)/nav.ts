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
};

const NAV: NavDefinition[] = [
  { href: "/dashboard", th: "ภาพรวม", ja: "ダッシュボード", en: "Dashboard", available: true },
  { href: "/pos", th: "ขายหน้าร้าน", ja: "店頭販売", en: "POS", permission: "sale.create", available: false },
  { href: "/products", th: "สินค้าและสต็อก", ja: "商品・在庫", en: "Products & Stock", permission: "product.view", available: false },
  { href: "/customers", th: "ลูกค้า", ja: "顧客", en: "Customers", permission: "customer.view", available: false },
  { href: "/customer-groups", th: "กลุ่มลูกค้า", ja: "顧客グループ", en: "Customer Groups", permission: "customer_group.manage", available: false },
  { href: "/tax-rates", th: "อัตราภาษี", ja: "税率", en: "Tax Rates", permission: "tax.manage", available: false },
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
  }));
}
