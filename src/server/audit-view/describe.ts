import type { Lang } from "@/lib/language";

type Label = { th: string; ja: string; en: string };

// What each recorded action means, in plain words. An action not listed here (a new
// feature, say) still shows, under its code.
const ACTIONS: Record<string, Label> = {
  "auth.login_failed": { th: "เข้าสู่ระบบไม่สำเร็จ", ja: "ログイン失敗", en: "Failed sign-in" },
  "auth.login_denied": { th: "ปฏิเสธการเข้าสู่ระบบ", ja: "ログイン拒否", en: "Sign-in denied" },
  "auth.password_change": { th: "เปลี่ยนรหัสผ่าน", ja: "パスワード変更", en: "Changed password" },
  "auth.password_reset": { th: "ตั้งรหัสผ่านใหม่", ja: "パスワード再設定", en: "Set a new password" },
  "auth.password_reset_requested": { th: "ขอลิงก์ตั้งรหัสผ่าน", ja: "再設定リンクを請求", en: "Asked for a password link" },
  "product.create": { th: "เพิ่มสินค้า", ja: "商品を追加", en: "Added a product" },
  "product.update": { th: "แก้ไขสินค้า", ja: "商品を編集", en: "Edited a product" },
  "product.price_import": { th: "อัปเดตราคา/ภาษีจากไฟล์", ja: "ファイルから価格・税率を更新", en: "Updated prices / tax from a file" },
  "product.price_update": { th: "เปลี่ยนราคาสินค้า", ja: "商品価格を変更", en: "Changed product prices" },
  "product.cost_update": { th: "เปลี่ยนราคาทุน", ja: "仕入原価を変更", en: "Changed cost price" },
  "inventory.stock_in": { th: "รับสินค้าเข้า", ja: "入庫", en: "Stock in" },
  "inventory.adjust": { th: "ปรับสต็อก", ja: "在庫調整", en: "Adjusted stock" },
  "inventory.receive": { th: "รับสินค้าเข้า (หลายรายการ)", ja: "まとめて入庫", en: "Received stock for several products" },
  "inventory.import": { th: "นำเข้าสินค้า/สต็อกจากไฟล์", ja: "ファイルから商品・在庫を取り込み", en: "Imported products / stock from a file" },
  "customer.create": { th: "เพิ่มลูกค้า", ja: "顧客を追加", en: "Added a customer" },
  "customer.update": { th: "แก้ไขลูกค้า", ja: "顧客を編集", en: "Edited a customer" },
  "customer.group_change": { th: "เปลี่ยนกลุ่มลูกค้า", ja: "顧客グループを変更", en: "Changed a customer's group" },
  "customer_group.create": { th: "เพิ่มกลุ่มลูกค้า", ja: "顧客グループを追加", en: "Added a customer group" },
  "customer_group.rename": { th: "เปลี่ยนชื่อกลุ่มลูกค้า", ja: "顧客グループ名を変更", en: "Renamed a customer group" },
  "customer_group.delete": { th: "ลบกลุ่มลูกค้า", ja: "顧客グループを削除", en: "Deleted a customer group" },
  "sale.create": { th: "ขายสินค้า", ja: "販売", en: "Made a sale" },
  "sale.edit": { th: "แก้ไขรายการสินค้าในออเดอร์", ja: "注文の商品を変更", en: "Edited the items of an order" },
  "sale.free": { th: "ให้สินค้าฟรี (0 เยน)", ja: "無償提供（0円）", en: "Gave items free (¥0)" },
  "sale.shipping_update": { th: "อัปเดตการจัดส่ง", ja: "配送情報を更新", en: "Updated shipping" },
  "role.permissions_update": { th: "แก้ไขสิทธิ์ของบทบาท", ja: "ロールの権限を変更", en: "Changed a role's permissions" },
  "sale.cancel": { th: "ยกเลิกการขาย", ja: "販売を取り消し", en: "Cancelled a sale" },
  "settings.update": { th: "แก้ไขข้อมูลร้าน", ja: "店舗情報を編集", en: "Edited store details" },
  "category.create": { th: "เพิ่มหมวดหมู่", ja: "カテゴリを追加", en: "Added a category" },
  "category.update": { th: "แก้ไขหมวดหมู่", ja: "カテゴリを編集", en: "Edited a category" },
  "category.reorder": { th: "จัดลำดับหมวดหมู่", ja: "カテゴリを並べ替え", en: "Reordered categories" },
  "pack_name.create": { th: "เพิ่มหน่วยสินค้า", ja: "パック名を追加", en: "Added a pack name" },
  "pack_name.update": { th: "แก้ไขหน่วยสินค้า", ja: "パック名を編集", en: "Edited a pack name" },
  "pack_name.reorder": { th: "จัดลำดับหน่วยสินค้า", ja: "パック名を並べ替え", en: "Reordered pack names" },
  "tax_rate.create": { th: "เพิ่มอัตราภาษี", ja: "税率を追加", en: "Added a tax rate" },
  "tax_rate.update": { th: "แก้ไขอัตราภาษี", ja: "税率を編集", en: "Edited a tax rate" },
  "tax_rate.set_default": { th: "ตั้งอัตราภาษีเริ่มต้น", ja: "デフォルト税率を設定", en: "Set the default tax rate" },
  "user.create": { th: "เพิ่มผู้ใช้", ja: "ユーザーを追加", en: "Added a user" },
  "user.create_owner": { th: "เพิ่มเจ้าของ", ja: "オーナーを追加", en: "Added an owner" },
  "user.update": { th: "แก้ไขผู้ใช้", ja: "ユーザーを編集", en: "Edited a user" },
  "user.role_change": { th: "เปลี่ยนบทบาทผู้ใช้", ja: "ユーザーの役割を変更", en: "Changed a user's role" },
  "user.deactivate": { th: "ปิดใช้งานผู้ใช้", ja: "ユーザーを無効化", en: "Deactivated a user" },
  "user.reactivate": { th: "เปิดใช้งานผู้ใช้อีกครั้ง", ja: "ユーザーを再有効化", en: "Reactivated a user" },
};

const FIELDS: Record<string, Label> = {
  sku: { th: "SKU", ja: "SKU", en: "SKU" },
  barcode: { th: "บาร์โค้ด", ja: "バーコード", en: "Barcode" },
  name: { th: "ชื่อ", ja: "名前", en: "Name" },
  nameTh: { th: "ชื่อไทย", ja: "タイ語名", en: "Thai name" },
  nameJa: { th: "ชื่อญี่ปุ่น", ja: "日本語名", en: "Japanese name" },
  displayName: { th: "ชื่อที่แสดง", ja: "表示名", en: "Display name" },
  email: { th: "อีเมล", ja: "メール", en: "Email" },
  phone: { th: "เบอร์โทร", ja: "電話", en: "Phone" },
  standardPrice: { th: "ราคามาตรฐาน", ja: "標準価格", en: "Standard price" },
  taxRate: { th: "อัตราภาษี %", ja: "税率 %", en: "Tax rate %" },
  packPrice: { th: "ราคาแพ็ค", ja: "パック価格", en: "Pack price" },
  groupPrices: { th: "ราคาพิเศษกลุ่ม", ja: "グループ特別価格", en: "Group prices" },
  costPrice: { th: "ราคาทุน", ja: "仕入原価", en: "Cost price" },
  ratePercentage: { th: "อัตรา %", ja: "税率 %", en: "Rate %" },
  isDefault: { th: "ค่าเริ่มต้น", ja: "デフォルト", en: "Default" },
  isActive: { th: "ใช้งาน", ja: "有効", en: "Active" },
  stockQuantity: { th: "สต็อก", ja: "在庫", en: "Stock" },
  lowStockThreshold: { th: "แจ้งเตือนเมื่อเหลือ", ja: "通知数量", en: "Low-stock alert at" },
  openingStock: { th: "จำนวนเริ่มต้น", ja: "初期在庫", en: "Opening quantity" },
  change: { th: "เปลี่ยนแปลง", ja: "増減", en: "Change" },
  fulfillment: { th: "รับสินค้า", ja: "受取方法", en: "Fulfilment" },
  carrier: { th: "ขนส่ง", ja: "配送業者", en: "Carrier" },
  granted: { th: "เพิ่มสิทธิ์", ja: "付与した権限", en: "Permissions given" },
  revoked: { th: "ถอนสิทธิ์", ja: "取り消した権限", en: "Permissions taken away" },
  reason: { th: "เหตุผล", ja: "理由", en: "Reason" },
  returns: { th: "คืนเข้าสต็อก", ja: "在庫に戻した数量", en: "Put back in stock" },
  status: { th: "สถานะ", ja: "状態", en: "Status" },
  trackingNumber: { th: "เลขพัสดุ", ja: "お問い合わせ番号", en: "Tracking number" },
  deliveryStatus: { th: "สถานะจัดส่ง", ja: "配送状況", en: "Delivery status" },
  fees: { th: "ค่าบริการจัดส่ง", ja: "配送料金", en: "Delivery charges" },
  companyNameJa: { th: "ชื่อบริษัท (ญี่ปุ่น)", ja: "会社名（日本語）", en: "Company (Japanese)" },
  companyNameEn: { th: "ชื่อบริษัท (อังกฤษ)", ja: "会社名（英語）", en: "Company (English)" },
  postalCode: { th: "รหัสไปรษณีย์", ja: "郵便番号", en: "Postal code" },
  addressJa: { th: "ที่อยู่ (ญี่ปุ่น)", ja: "住所（日本語）", en: "Address (Japanese)" },
  addressEn: { th: "ที่อยู่ (อังกฤษ)", ja: "住所（英語）", en: "Address (English)" },
  tNumber: { th: "เลขทะเบียน T", ja: "登録番号 (T)", en: "T-number" },
  receiptNumber: { th: "เลขที่ใบเสร็จ", ja: "レシート番号", en: "Receipt no." },
  total: { th: "ยอดรวม", ja: "合計", en: "Total" },
  discountAmount: { th: "ส่วนลด", ja: "割引", en: "Discount" },
  printNote: { th: "หมายเหตุสำหรับลูกค้า (พิมพ์)", ja: "お客様へのメモ（印刷）", en: "Note for the customer (printed)" },
  discountNote: { th: "เหตุผลที่ให้ส่วนลด", ja: "割引の理由", en: "Discount reason" },
  paymentMethod: { th: "ชำระโดย", ja: "支払方法", en: "Payment" },
  lines: { th: "จำนวนรายการ", ja: "明細数", en: "Lines" },
  weights: { th: "น้ำหนักที่ชั่ง (กก.)", ja: "計量した重さ (kg)", en: "Weights (kg)" },
  freeLines: { th: "รายการที่ให้ฟรี", ja: "無償の明細数", en: "Free lines" },
  freeReason: { th: "เหตุผลที่ให้ฟรี", ja: "無償の理由", en: "Free because" },
  freeNote: { th: "หมายเหตุการให้ฟรี", ja: "無償のメモ", en: "Free note" },
  revision: { th: "ครั้งที่แก้ไข", ja: "訂正回数", en: "Revision" },
  products: { th: "จำนวนสินค้า", ja: "商品数", en: "Products" },
  items: { th: "รายการ", ja: "明細", en: "Items" },
  pack: { th: "แพ็ค", ja: "パック", en: "Pack" },
  packs: { th: "แพ็คที่ขาย", ja: "販売したパック", en: "Packs sold" },
  note: { th: "หมายเหตุ", ja: "メモ", en: "Note" },
  sortOrder: { th: "ลำดับ", ja: "並び順", en: "Order" },
  order: { th: "ลำดับ", ja: "並び順", en: "Order" },
  fileName: { th: "ไฟล์", ja: "ファイル", en: "File" },
  rows: { th: "จำนวนแถว", ja: "行数", en: "Rows" },
  updated: { th: "สินค้าที่อัปเดต", ja: "更新した商品", en: "Products updated" },
  applied: { th: "เปลี่ยนสต็อก", ja: "在庫変更", en: "Changed" },
  unchanged: { th: "ไม่เปลี่ยน", ja: "変更なし", en: "Unchanged" },
  preferredLanguage: { th: "ภาษา", ja: "言語", en: "Language" },
  roleId: { th: "บทบาท", ja: "役割", en: "Role" },
  role: { th: "บทบาท", ja: "役割", en: "Role" },
};

const bilingual = (label: Label, lang: Lang) => `${label[lang]} (${label.en})`;

export function actionLabel(action: string, lang: Lang): string {
  const label = ACTIONS[action];
  return label ? bilingual(label, lang) : action;
}

const SECRET_KEY = /pass|token|secret|hash|otp|key/i;
const COST_KEYS = new Set(["costPrice"]);
const SHOWN_AS_SUBJECT = ["receiptNumber", "sku", "name", "nameTh", "displayName", "email", "fileName"] as const;

export type Change = { field: string; from: string | null; to: string | null };

function format(key: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (key === "order" && Array.isArray(value)) return `${value.length}`;
  if (typeof value === "boolean") return value ? "✓" : "✗";
  if (typeof value === "string" || typeof value === "number") return String(value);
  const json = JSON.stringify(value);
  return json.length > 160 ? `${json.slice(0, 160)}…` : json;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

// The fields that differ between "before" and "after", top level only. A new record
// has no "before", so every field of it is listed. Secrets are never shown, and the
// cost price only to people who may see costs.
export function changesOf(before: unknown, after: unknown, lang: Lang, canViewCost: boolean): Change[] {
  const from = asRecord(before);
  const to = asRecord(after);
  const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])];
  const changes: Change[] = [];
  for (const key of keys) {
    if (SECRET_KEY.test(key)) continue;
    if (JSON.stringify(from[key]) === JSON.stringify(to[key])) continue;
    const hidden = COST_KEYS.has(key) && !canViewCost;
    changes.push({
      field: FIELDS[key] ? bilingual(FIELDS[key], lang) : key,
      from: hidden ? "•••" : format(key, from[key]),
      to: hidden ? "•••" : format(key, to[key]),
    });
  }
  return changes;
}

// What the entry is about (a SKU, a person, a file ...), when the data says so.
export function subjectOf(before: unknown, after: unknown): string | null {
  for (const source of [asRecord(after), asRecord(before)]) {
    for (const key of SHOWN_AS_SUBJECT) {
      const value = source[key];
      if (typeof value === "string" && value) return value;
    }
  }
  return null;
}

// The email typed in a sign-in that failed or was denied (nobody is signed in then).
export function typedEmailOf(after: unknown): string | null {
  const email = asRecord(after).email;
  return typeof email === "string" ? email : null;
}
