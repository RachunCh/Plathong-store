export type PermissionDefinition = {
  code: string;
  module: string;
  nameTh: string;
  nameJa: string;
};

export const PERMISSIONS = [
  { code: "product.view", module: "product", nameTh: "ดูสินค้า", nameJa: "商品の閲覧" },
  { code: "product.manage", module: "product", nameTh: "จัดการสินค้าและหมวดหมู่", nameJa: "商品・カテゴリの管理" },
  { code: "product.price.edit", module: "product", nameTh: "แก้ไขราคาสินค้า", nameJa: "販売価格の編集" },
  { code: "product.cost.view", module: "product", nameTh: "ดูราคาทุนสินค้า", nameJa: "仕入原価の閲覧" },
  { code: "product.cost.edit", module: "product", nameTh: "แก้ไขราคาทุนสินค้า", nameJa: "仕入原価の編集" },
  { code: "inventory.adjust", module: "inventory", nameTh: "ปรับปรุงสต็อก", nameJa: "在庫の調整" },
  { code: "customer.view", module: "customer", nameTh: "ดูลูกค้า", nameJa: "顧客の閲覧" },
  { code: "customer.manage", module: "customer", nameTh: "จัดการลูกค้า (รวมการกำหนดกลุ่ม)", nameJa: "顧客の管理（グループ割り当て含む）" },
  { code: "customer.create", module: "customer", nameTh: "เพิ่มลูกค้าใหม่", nameJa: "顧客の新規登録" },
  { code: "customer_group.manage", module: "customer", nameTh: "จัดการกลุ่มลูกค้า", nameJa: "顧客グループの管理" },
  { code: "sale.create", module: "sale", nameTh: "สร้างรายการขาย", nameJa: "販売の作成" },
  { code: "sale.view", module: "sale", nameTh: "ดูรายการขายและใบเสร็จทั้งหมด", nameJa: "すべての販売・レシートの閲覧" },
  { code: "sale.cancel", module: "sale", nameTh: "ยกเลิกรายการขาย", nameJa: "販売の取り消し" },
  { code: "sale.price_override", module: "sale", nameTh: "แก้ไขราคาขายหน้าร้าน", nameJa: "販売価格の上書き" },
  { code: "sale.free", module: "sale", nameTh: "ขายฟรี (0 เยน)", nameJa: "無償での提供（0円）" },
  { code: "order.approve_payment", module: "order", nameTh: "อนุมัติการชำระเงิน", nameJa: "入金の承認" },
  { code: "order.delete", module: "order", nameTh: "ลบออเดอร์", nameJa: "注文の削除" },
  { code: "tax.manage", module: "tax", nameTh: "จัดการอัตราภาษี", nameJa: "税率の管理" },
  { code: "user.manage", module: "user", nameTh: "จัดการผู้ใช้", nameJa: "ユーザーの管理" },
  { code: "role.manage", module: "user", nameTh: "จัดการบทบาทและสิทธิ์", nameJa: "ロールと権限の管理" },
  { code: "settings.manage", module: "settings", nameTh: "จัดการการตั้งค่าระบบ", nameJa: "システム設定の管理" },
  { code: "audit.view", module: "audit", nameTh: "ดูบันทึกการตรวจสอบ", nameJa: "監査ログの閲覧" },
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
    description: "Manages day-to-day operations; cannot manage roles or settings.",
    permissions: PERMISSIONS.map((permission) => permission.code).filter(
      (code) => code !== "role.manage" && code !== "settings.manage",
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
    ],
  },
] as const satisfies readonly {
  code: string;
  nameTh: string;
  nameJa: string;
  description: string;
  permissions: readonly PermissionCode[];
}[];
