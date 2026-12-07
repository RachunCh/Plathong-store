import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/session";

// The blank stock file people fill in. Headers are Thai / Japanese with the English
// name in brackets (the importer reads the English part).
const HEADERS = [
  "รหัสสินค้า / 商品コード (SKU)",
  "บาร์โค้ด / バーコード (Barcode)",
  "ประเภท / 種別 (Type)",
  "จำนวน / 数量 (Quantity)",
  "หมายเหตุ / メモ (Note)",
];

const EXAMPLES = [
  ["PT-000001", "", "in", "24", "Delivery from supplier"],
  ["", "4901234567894", "count", "37", "Counted on the shelf"],
];

const HELP = [
  ["Type / ประเภท / 種別", "Meaning / ความหมาย / 意味"],
  ["in", "Stock in: ADD the quantity to the current stock. รับเข้า: บวกจำนวนเพิ่ม。 入庫：現在の在庫に加算。"],
  ["count", "Counted quantity: SET the stock to this number; the Note (reason) is required. นับสต็อก: ตั้งสต็อกเป็นจำนวนนี้ ต้องมีหมายเหตุ。 棚卸：在庫をこの数にする（メモ必須）。"],
  ["SKU / Barcode", "Fill SKU. If SKU is empty, the Barcode is used. กรอก SKU ถ้าไม่มีจะใช้บาร์โค้ด。 SKUを入力。空欄ならバーコードを使用。"],
  ["Rules", "One row per product, whole numbers only, up to 3,000 rows. Nothing is saved if any row is wrong. 1 แถวต่อ 1 สินค้า / 1商品につき1行。"],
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
    const lines = [HEADERS, ...EXAMPLES].map((row) => row.map(quote).join(","));
    // The BOM makes Excel open Thai and Japanese text correctly.
    return new NextResponse(`\uFEFF${lines.join("\r\n")}\r\n`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="stock-import-template.csv"',
        "cache-control": "private, no-store",
      },
    });
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Stock");
  sheet.addRow(HEADERS).font = { bold: true };
  EXAMPLES.forEach((row) => sheet.addRow(row));
  sheet.columns = [{ width: 30 }, { width: 32 }, { width: 22 }, { width: 24 }, { width: 36 }];
  // Barcodes and SKUs are text, so Excel never turns them into numbers.
  sheet.getColumn(1).numFmt = "@";
  sheet.getColumn(2).numFmt = "@";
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
      "content-disposition": 'attachment; filename="stock-import-template.xlsx"',
      "cache-control": "private, no-store",
    },
  });
}
