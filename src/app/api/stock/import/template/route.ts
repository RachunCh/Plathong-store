import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";

// The blank file people fill in: it creates new products and changes the stock of existing
// ones. Headers are Thai / Japanese with the English name in brackets (the importer reads
// the English part).
const HEADERS = [
  "รหัสสินค้า / 商品コード (SKU)",
  "บาร์โค้ด / バーコード (Barcode)",
  "ชื่อสินค้า ไทย / 商品名 タイ語 (Name TH)",
  "ชื่อสินค้า ญี่ปุ่น / 商品名 日本語 (Name JA)",
  "หมวดหมู่ / カテゴリ (Category)",
  "ราคาขาย รวมภาษี / 販売価格 税込 (Price)",
  "ราคาทุน รวมภาษี / 仕入原価 税込 (Cost)",
  "อัตราภาษี % / 税率 % (Tax rate)",
  "ขายตามน้ำหนัก / 計り売り (Sold by weight)",
  "แจ้งเตือนสต็อกต่ำ / 在庫僅少通知 (Low stock alert)",
  "หน่วยสินค้า / パック名 (Pack name)",
  "จำนวนในแพ็ค / パック入数 (Pack contents)",
  "ราคาแพ็ค รวมภาษี / パック価格 税込 (Pack price)",
  "บาร์โค้ดแพ็ค / パックバーコード (Pack barcode)",
  "ประเภท / 種別 (Type)",
  "จำนวน / 数量 (Quantity)",
  "หมายเหตุ / メモ (Note)",
];

const EXAMPLES = [
  // A new product: its SKU is not in the shop yet, so the names, price and cost are filled in.
  ["PT-000101", "4901234567894", "ข้าวหอมมะลิ 5 กก.", "ジャスミン米 5kg", "", "1980", "1500", "8", "no", "5", "กล่อง", "4", "7500", "4901234567900", "in", "24", "Opening stock"],
  ["PT-000102", "", "หมูสไลซ์", "豚肉スライス", "", "4000", "2500", "8", "yes", "", "ถุง", "0.25", "1200", "", "in", "10.5", "Opening stock"],
  // An existing SKU: leave names, price and cost empty; only Type, Quantity and Note are used.
  ["PT-000001", "", "", "", "", "", "", "", "", "", "", "", "", "", "in", "24", "Delivery from supplier"],
  ["", "4909876543210", "", "", "", "", "", "", "", "", "", "", "", "", "count", "37", "Counted on the shelf"],
];

const HELP = [
  ["Column / คอลัมน์ / 列", "Meaning / ความหมาย / 意味"],
  ["SKU / Barcode", "A SKU the shop already has = change that product's stock. A new SKU with names and price = create a new product. Barcode alone can only find an existing product. SKU ที่มีอยู่แล้ว = เปลี่ยนสต็อก / SKU ใหม่ + ชื่อ + ราคา = สร้างสินค้าใหม่ / 既存のSKU＝在庫変更、新しいSKU＋商品名＋価格＝新規作成。"],
  ["Name TH / Name JA", "New products only, both required. สินค้าใหม่เท่านั้น ต้องกรอกทั้งสองภาษา / 新規のみ、両方必須。"],
  ["Category", "New products only, optional. Must match the Thai or Japanese name of an existing category. ไม่บังคับ / 任意。既存カテゴリ名と一致させる。"],
  ["Price", "New products only, required. Whole yen, tax included, above 0. ราคารวมภาษี เยนเต็มหน่วย มากกว่า 0 / 税込の整数、0円より大きい。"],
  ["Cost", "New products only, REQUIRED (the Owner's profit report is worked out from it). Whole yen, tax included, 0 or more (0 for gifts); per kg for products sold by weight. ต้องกรอก ราคาทุนรวมภาษี ต่อกก. ถ้าขายตามน้ำหนัก / 必須。税込の仕入原価（計り売りは1kgあたり）。景品は0。"],
  ["Tax rate", "New products only. An active rate such as 8 or 10; empty = the default rate. ว่าง = อัตราเริ่มต้น / 空欄＝標準税率。"],
  ["Sold by weight", "New products only. yes / no (empty = no). Only weight products may have decimal quantities (up to 3 places). yes / no ว่าง = no / yes・no（空欄＝no）。"],
  ["Low stock alert", "New products only, optional whole number (empty = 0). ไม่บังคับ / 任意。"],
  ["Pack name / Pack contents / Pack price / Pack barcode", "New products only, optional: a second price for a fixed pack (e.g. a box of 4 for ¥7,500, or a 0.25 kg bag for ¥1,200). Leave all four empty for no pack. Pack name must match the Thai or Japanese name of an active name on the Pack Names screen; contents = whole pieces, 2 or more (kg with up to 3 decimals for a product sold by weight); price = whole yen, tax included; the barcode is optional and may not be used by any other product or pack. สินค้าใหม่เท่านั้น เว้นว่างทั้งสี่ช่องถ้าไม่มีแพ็ค / 新規のみ・任意。4列すべて空欄ならパックなし。パック名は「パック名」画面の有効な名前と一致させる。"],
  ["Type", "in = stock in: ADD the quantity to the current stock. count = counted quantity: SET the stock to this number, the Note (reason) is required. For a new product the Quantity is the opening stock and Type may be empty. in = บวกเพิ่ม / count = ตั้งเป็นจำนวนที่นับ ต้องมีหมายเหตุ / in＝加算、count＝在庫をその数にする（メモ必須）。"],
  ["Quantity / Note", "For a new product: the opening stock (empty = 0) and an optional note. Existing products: the stock change. สินค้าใหม่ = สต็อกเริ่มต้น / 新規＝初期在庫。"],
  ["Rules", "One row per product, whole numbers unless sold by weight, up to 3,000 rows. This file never changes an existing product's name, price or other details: for a SKU the shop already has, leave the names and price EMPTY (or exactly the same), otherwise the row is refused. Nothing is saved if any row is wrong. สินค้าเดิมไม่ถูกแก้ชื่อ/ราคา ถ้า SKU มีอยู่แล้ว ให้เว้นชื่อและราคาว่าง / 既存SKUは商品名・価格を空欄に（同じ値ならOK）。違うとエラーになります。"],
  ["Examples", "The Example sheet shows a new product, a weighed product, a stock in and a count. Copy a row to the Products sheet to use it; the Products sheet itself is empty so nothing is imported by accident. ตัวอย่างอยู่ในแผ่น Example คัดลอกไปใช้ / 例は Example シートにあります。"],
];

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasPermission(user, "inventory.adjust")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const format = new URL(request.url).searchParams.get("format") === "csv" ? "csv" : "xlsx";

  if (format === "csv") {
    const quote = (cell: string) => `"${cell.replace(/"/g, '""')}"`;
    // Only the headers: example rows in the file people fill in would be imported as real data.
    const lines = [HEADERS].map((row) => row.map(quote).join(","));
    // The BOM makes Excel open Thai and Japanese text correctly.
    return new NextResponse(`\uFEFF${lines.join("\r\n")}\r\n`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="product-import-template.csv"',
        "cache-control": "private, no-store",
      },
    });
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Products");
  sheet.addRow(HEADERS).font = { bold: true };
  sheet.columns = [{ width: 28 }, { width: 28 }, { width: 34 }, { width: 34 }, { width: 24 }, { width: 28 }, { width: 28 }, { width: 24 }, { width: 28 }, { width: 30 }, { width: 22 }, { width: 22 }, { width: 28 }, { width: 22 }, { width: 22 }, { width: 22 }, { width: 32 }];
  // Barcodes and SKUs are text, so Excel never turns them into numbers.
  sheet.getColumn(1).numFmt = "@";
  sheet.getColumn(2).numFmt = "@";
  sheet.getColumn(5).numFmt = "@";
  sheet.getColumn(14).numFmt = "@";
  // The examples are on their own sheet: the importer reads only the first sheet, so they can
  // never be imported by accident (copy a row over to use it).
  const example = workbook.addWorksheet("Example");
  example.addRow(HEADERS).font = { bold: true };
  EXAMPLES.forEach((row) => example.addRow(row));
  example.columns = sheet.columns;
  example.getColumn(1).numFmt = "@";
  example.getColumn(2).numFmt = "@";
  example.getColumn(14).numFmt = "@";
  const help = workbook.addWorksheet("Help");
  HELP.forEach((row, index) => {
    const added = help.addRow(row);
    if (index === 0) added.font = { bold: true };
  });
  help.columns = [{ width: 24 }, { width: 120 }];

  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="product-import-template.xlsx"',
      "cache-control": "private, no-store",
    },
  });
}
