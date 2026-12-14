export type PermissionDefinition = {
  code: string;
  module: string;
  nameTh: string;
  nameJa: string;
  // Every permission needs an English name (shown second on the Roles screen), so a new one
  // can't be added without it.
  nameEn: string;
  // Not used by any screen yet; the Roles screen says so.
  planned?: boolean;
};

// The headings of the Roles screen. A module that is not listed still shows (under its code).
export const MODULE_LABELS: Record<string, { th: string; ja: string; en: string }> = {
  product: { th: "สินค้า", ja: "商品", en: "Products" },
  inventory: { th: "สต็อก", ja: "在庫", en: "Stock" },
  customer: { th: "ลูกค้า", ja: "顧客", en: "Customers" },
  sale: { th: "การขาย", ja: "販売", en: "Sales" },
  order: { th: "ออเดอร์", ja: "注文", en: "Orders" },
  tax: { th: "ภาษี", ja: "税", en: "Tax" },
  user: { th: "ผู้ใช้และบทบาท", ja: "ユーザーとロール", en: "Users and roles" },
  settings: { th: "ตั้งค่า", ja: "設定", en: "Settings" },
  audit: { th: "บันทึกการตรวจสอบ", ja: "監査ログ", en: "Audit" },
  report: { th: "รายงาน", ja: "レポート", en: "Reports" },
};

// Only the Owner may ever hold these: giving them to another role would let that role hand
// itself everything.
// The profit report uses cost prices: the owner does not want anyone else to see it, ever.
export const OWNER_ONLY_PERMISSIONS: readonly string[] = ["role.manage", "report.profit"];

export const PERMISSIONS = [
  { code: "product.view", module: "product", nameTh: "ดูสินค้า", nameJa: "商品の閲覧", nameEn: "View products" },
  { code: "product.manage", module: "product", nameTh: "จัดการสินค้าและหมวดหมู่", nameJa: "商品・カテゴリの管理", nameEn: "Manage products and categories" },
  { code: "product.price.edit", module: "product", nameTh: "แก้ไขราคาสินค้า", nameJa: "販売価格の編集", nameEn: "Edit product prices" },
  { code: "product.cost.view", module: "product", nameTh: "ดูราคาทุนสินค้า", nameJa: "仕入原価の閲覧", nameEn: "View product cost prices" },
  { code: "product.cost.edit", module: "product", nameTh: "แก้ไขราคาทุนสินค้า", nameJa: "仕入原価の編集", nameEn: "Edit product cost prices" },
  { code: "inventory.adjust", module: "inventory", nameTh: "ปรับปรุงสต็อก", nameJa: "在庫の調整", nameEn: "Adjust stock, and import products / stock" },
  { code: "customer.view", module: "customer", nameTh: "ดูลูกค้า", nameJa: "顧客の閲覧", nameEn: "View customers" },
  { code: "customer.manage", module: "customer", nameTh: "จัดการลูกค้า (รวมการกำหนดกลุ่ม)", nameJa: "顧客の管理（グループ割り当て含む）", nameEn: "Edit customers and set their group" },
  { code: "customer.create", module: "customer", nameTh: "เพิ่มลูกค้าใหม่", nameJa: "顧客の新規登録", nameEn: "Add new customers" },
  { code: "customer_group.manage", module: "customer", nameTh: "จัดการกลุ่มลูกค้า", nameJa: "顧客グループの管理", nameEn: "Manage customer groups" },
  { code: "sale.create", module: "sale", nameTh: "สร้างรายการขาย", nameJa: "販売の作成", nameEn: "Sell at the register (POS)" },
  { code: "sale.view", module: "sale", nameTh: "ดูรายการขายและใบเสร็จทั้งหมด", nameJa: "すべての販売・レシートの閲覧", nameEn: "View all sales and receipts" },
  { code: "sale.cancel", module: "sale", nameTh: "ยกเลิกรายการขาย", nameJa: "販売の取り消し", nameEn: "Cancel sales" },
  { code: "sale.price_override", module: "sale", nameTh: "แก้ไขราคาขายหน้าร้าน", nameJa: "販売価格の上書き", nameEn: "Change the price at the register", planned: true },
  { code: "sale.edit", module: "sale", nameTh: "แก้ไขรายการสินค้าในออเดอร์ COD", nameJa: "代引き注文の商品変更", nameEn: "Edit items of cash-on-delivery orders" },
  { code: "sale.free", module: "sale", nameTh: "ขายฟรี (0 เยน)", nameJa: "無償での提供（0円）", nameEn: "Give items free (¥0)" },
  { code: "order.approve_payment", module: "order", nameTh: "อนุมัติการชำระเงิน", nameJa: "入金の承認", nameEn: "Approve payments", planned: true },
  { code: "order.delete", module: "order", nameTh: "ลบออเดอร์", nameJa: "注文の削除", nameEn: "Delete orders", planned: true },
  { code: "tax.manage", module: "tax", nameTh: "จัดการอัตราภาษี", nameJa: "税率の管理", nameEn: "Manage tax rates" },
  { code: "user.manage", module: "user", nameTh: "จัดการผู้ใช้", nameJa: "ユーザーの管理", nameEn: "Manage users" },
  { code: "role.manage", module: "user", nameTh: "จัดการบทบาทและสิทธิ์", nameJa: "ロールと権限の管理", nameEn: "Manage roles and permissions" },
  { code: "settings.manage", module: "settings", nameTh: "จัดการการตั้งค่าระบบ", nameJa: "システム設定の管理", nameEn: "Manage store details" },
  { code: "audit.view", module: "audit", nameTh: "ดูบันทึกการตรวจสอบ", nameJa: "監査ログの閲覧", nameEn: "View the audit log" },
  { code: "report.sales", module: "report", nameTh: "ดูรายงานการขาย", nameJa: "売上レポートの閲覧", nameEn: "View the sales report" },
  { code: "report.profit", module: "report", nameTh: "ดูรายงานกำไร (เจ้าของเท่านั้น)", nameJa: "利益レポートの閲覧（オーナーのみ）", nameEn: "View the profit report (Owner only)" },
] as const satisfies readonly PermissionDefinition[];

export type PermissionCode = (typeof PERMISSIONS)[number]["code"];

export const ROLES = [
  {
    code: "owner",
    nameTh: "เจ้าของ",
    nameJa: "オーナー",
    description: "Full access, including roles and system settings.",
    permissions: PERMISSIONS.map((permission) => permission.code),
  },
  {
    code: "admin",
    nameTh: "ผู้ดูแลระบบ",
    nameJa: "管理者",
    description: "Manages day-to-day operations; cannot manage roles or settings, or see the audit log.",
    permissions: PERMISSIONS.map((permission) => permission.code).filter(
      (code) => !OWNER_ONLY_PERMISSIONS.includes(code) && code !== "settings.manage" && code !== "audit.view",
    ),
  },
  {
    code: "staff",
    nameTh: "พนักงาน",
    nameJa: "スタッフ",
    description:
      "In-store sales and customer records; cannot edit prices or access settings.",
    permissions: [
      "product.view",
      "customer.view",
      "customer.manage",
      "sale.create",
      "sale.view",
      "sale.cancel",
      "sale.free",
    ],
  },
] as const satisfies readonly {
  code: string;
  nameTh: string;
  nameJa: string;
  description: string;
  permissions: readonly PermissionCode[];
}[];
