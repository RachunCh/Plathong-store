export type PermissionDefinition = {
  code: string;
  module: string;
  nameTh: string;
  nameJa: string;
};

export const PERMISSIONS = [
  { code: "product.view", module: "product", nameTh: "ดูสินค้า", nameJa: "商品の閲覧" },
  { code: "product.cost.view", module: "product", nameTh: "ดูราคาต้นทุน", nameJa: "原価の閲覧" },
  { code: "product.price.edit", module: "product", nameTh: "แก้ไขราคาสินค้า", nameJa: "販売価格の編集" },
  { code: "inventory.adjust", module: "inventory", nameTh: "ปรับปรุงสต็อก", nameJa: "在庫の調整" },
  { code: "sale.create", module: "sale", nameTh: "สร้างรายการขาย", nameJa: "販売の作成" },
  { code: "sale.price_override", module: "sale", nameTh: "แก้ไขราคาขายหน้าร้าน", nameJa: "販売価格の上書き" },
  { code: "sale.at_cost", module: "sale", nameTh: "ขายในราคาทุน", nameJa: "原価での販売" },
  { code: "sale.free", module: "sale", nameTh: "ขายฟรี (0 เยน)", nameJa: "無償での提供（0円）" },
  { code: "order.approve_payment", module: "order", nameTh: "อนุมัติการชำระเงิน", nameJa: "入金の承認" },
  { code: "order.delete", module: "order", nameTh: "ลบออเดอร์", nameJa: "注文の削除" },
  { code: "tax.manage", module: "tax", nameTh: "จัดการอัตราภาษี", nameJa: "税率の管理" },
  { code: "report.profit.view", module: "report", nameTh: "ดูรายงานกำไร", nameJa: "利益レポートの閲覧" },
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
    description: "In-store sales only; no cost, profit, or settings access.",
    permissions: ["product.view", "sale.create"],
  },
] as const satisfies readonly {
  code: string;
  nameTh: string;
  nameJa: string;
  description: string;
  permissions: readonly PermissionCode[];
}[];
