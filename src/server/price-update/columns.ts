// The columns of the price file (no server-only code, so tests and the export both use it). The file has the SKU
// (which finds the product again when the file comes back), the product names for reading only, and the price
// columns that can be changed. Nothing else about a product (stock, category, barcode, names) is in it.

export const PRICE_HEADERS = {
  sku: "รหัสสินค้า / 商品コード (SKU)",
  nameTh: "ชื่อสินค้า (ไทย) / タイ語名 (Name TH)",
  nameJa: "ชื่อสินค้า (ญี่ปุ่น) / 日本語名 (Name JA)",
  taxRate: "อัตราภาษี % / 税率 (Tax rate)",
  price: "ราคาขาย รวมภาษี / 販売価格 税込 (Price)",
  cost: "ราคาทุน รวมภาษี / 仕入原価 税込 (Cost)",
  packPrice: "ราคาแพ็ค รวมภาษี / パック価格 税込 (Pack price)",
} as const;

// One column per customer group: "ราคากลุ่ม / グループ価格 (Group price: Wholesale)".
export const groupHeader = (groupName: string) => `ราคากลุ่ม / グループ価格 (Group price: ${groupName})`;

// One column per customer group for the pack's special price: "ราคาแพ็คกลุ่ม / パックグループ価格 (Pack group price: Wholesale)".
export const packGroupHeader = (groupName: string) => `ราคาแพ็คกลุ่ม / パックグループ価格 (Pack group price: ${groupName})`;

// The most rows one file may have.
export const MAX_PRICE_ROWS = 3000;
