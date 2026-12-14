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
  ["PT-000101", "4901234567894", "ข้าวหอมมะลิ 5 กก.", "ジャスミン米 5kg", "", "1980", "1500", "8", "no", "5", "กล่อง", "4", "7500", "4901234567900", "in", "24", "สต็อกเริ่มต้น"],
  ["PT-000102", "", "หมูสไลซ์", "豚肉スライス", "", "4000", "2500", "8", "yes", "", "ถุง", "0.25", "1200", "", "in", "10.5", "สต็อกเริ่มต้น"],
  // An existing SKU: leave names, price and cost empty; only Type, Quantity and Note are used.
  ["PT-000001", "", "", "", "", "", "", "", "", "", "", "", "", "", "in", "24", "รับสินค้าจากซัพพลายเออร์"],
  ["", "4909876543210", "", "", "", "", "", "", "", "", "", "", "", "", "count", "37", "นับจากชั้นวาง"],
];

const HELP = [
  ["คอลัมน์ / 列", "คำอธิบาย (ภาษาไทย)", "説明（日本語）"],
  [
    "รหัสสินค้า (SKU) / บาร์โค้ด (Barcode)",
    "SKU ที่มีอยู่ในร้านแล้ว = เปลี่ยนสต็อกของสินค้านั้น\nSKU ใหม่ + ชื่อ + ราคาขาย + ราคาทุน = สร้างสินค้าใหม่\nบาร์โค้ดอย่างเดียวใช้ค้นหาสินค้าเดิมได้เท่านั้น สร้างสินค้าใหม่ไม่ได้",
    "既存のSKU＝その商品の在庫を変更します。\n新しいSKU＋商品名＋販売価格＋仕入原価＝新規商品を作成します。\nバーコードだけでは既存商品の検索のみで、新規作成はできません。",
  ],
  [
    "ชื่อสินค้า ไทย / ญี่ปุ่น (Name TH / Name JA)",
    "สินค้าใหม่เท่านั้น ต้องกรอกทั้งสองภาษา",
    "新規商品のみ。タイ語名・日本語名の両方が必須です。",
  ],
  [
    "หมวดหมู่ (Category)",
    "สินค้าใหม่เท่านั้น ไม่บังคับ ต้องตรงกับชื่อไทยหรือญี่ปุ่นของหมวดหมู่ที่มีอยู่",
    "新規商品のみ・任意。既存カテゴリのタイ語名または日本語名と一致させてください。",
  ],
  [
    "ราคาขาย (Price)",
    "สินค้าใหม่เท่านั้น ต้องกรอก เป็นเยนเต็มหน่วย รวมภาษี มากกว่า 0 (สินค้าชั่งขายกรอกเป็นราคาต่อกก.)",
    "新規商品のみ・必須。税込の整数（円）、0円より大きい金額。計り売り商品は1kgあたりの価格。",
  ],
  [
    "ราคาทุน (Cost)",
    "สินค้าใหม่เท่านั้น ต้องกรอก (รายงานกำไรของเจ้าของคำนวณจากราคานี้) เป็นเยนเต็มหน่วย รวมภาษี 0 ขึ้นไป (ของแถมใส่ 0) สินค้าชั่งขายกรอกเป็นราคาต่อกก.",
    "新規商品のみ・必須（オーナーの利益レポートはこの金額で計算されます）。税込の整数（円）、0以上。景品は0。計り売り商品は1kgあたり。",
  ],
  [
    "อัตราภาษี % (Tax rate)",
    "สินค้าใหม่เท่านั้น ใส่อัตราที่เปิดใช้งาน เช่น 8 หรือ 10 ถ้าเว้นว่างจะใช้อัตราเริ่มต้น",
    "新規商品のみ。有効な税率（例：8 または 10）。空欄の場合は標準の税率になります。",
  ],
  [
    "ขายตามน้ำหนัก (Sold by weight)",
    "สินค้าใหม่เท่านั้น ใส่ yes หรือ no (ว่าง = no) เฉพาะสินค้าชั่งขายเท่านั้นที่มีจำนวนทศนิยมได้ (ไม่เกิน 3 ตำแหน่ง)",
    "新規商品のみ。yes または no（空欄＝no）。小数の数量（小数点以下3桁まで）は計り売り商品だけです。",
  ],
  [
    "แจ้งเตือนสต็อกต่ำ (Low stock alert)",
    "สินค้าใหม่เท่านั้น ไม่บังคับ เป็นจำนวนเต็ม (ว่าง = 0)",
    "新規商品のみ・任意。整数（空欄＝0）。",
  ],
  [
    "หน่วยสินค้า / จำนวนในแพ็ค / ราคาแพ็ค / บาร์โค้ดแพ็ค (Pack name / Pack contents / Pack price / Pack barcode)",
    "สินค้าใหม่เท่านั้น ไม่บังคับ ใช้ตั้งราคาที่สองสำหรับแพ็คที่ขายเป็นชุด เช่น 1 กล่องมี 4 ชิ้น ราคา ¥7,500 หรือถุง 0.25 กก. ราคา ¥1,200\nถ้าไม่มีแพ็คให้เว้นว่างทั้ง 4 ช่อง\n• หน่วยสินค้า: ต้องตรงกับชื่อไทยหรือญี่ปุ่นของหน่วยสินค้าที่เปิดใช้งาน (เมนู หน่วยสินค้า)\n• จำนวนในแพ็ค: สินค้านับชิ้น = จำนวนเต็มตั้งแต่ 2 ขึ้นไป / สินค้าชั่งขาย = กก. ทศนิยมไม่เกิน 3 ตำแหน่ง\n• ราคาแพ็ค: เยนเต็มหน่วย รวมภาษี มากกว่า 0\n• บาร์โค้ดแพ็ค: ไม่บังคับ และต้องไม่ซ้ำกับบาร์โค้ดของสินค้าหรือแพ็คอื่น\nขายแพ็คที่หน้าขายจะตัดสต็อกตามจำนวนในแพ็ค",
    "新規商品のみ・任意。セット販売する「パック」の2つ目の価格を設定します（例：4個入りの箱を¥7,500、0.25kgの袋を¥1,200）。\nパックがない場合は4列とも空欄にしてください。\n• パック名：有効なパック名（「パック名」メニュー）のタイ語名または日本語名と一致させる\n• パック入数：個数で売る商品＝2以上の整数／計り売り商品＝kg（小数点以下3桁まで）\n• パック価格：税込の整数（円）、0円より大きい金額\n• パックバーコード：任意。他の商品・パックのバーコードと重複不可\nレジでパックを売ると、入数分の在庫が減ります。",
  ],
  [
    "ประเภท (Type)",
    "in = รับเข้า: บวกจำนวนเพิ่มเข้าสต็อกปัจจุบัน\ncount = จำนวนที่นับได้: ตั้งสต็อกเป็นจำนวนนี้ ต้องกรอกหมายเหตุ (เหตุผล)\nสินค้าใหม่: จำนวนคือสต็อกเริ่มต้น และเว้นประเภทว่างได้",
    "in＝入庫：現在の在庫に数量を加算します。\ncount＝棚卸の数量：在庫をその数に合わせます。メモ（理由）が必須です。\n新規商品：数量は初期在庫になり、種別は空欄でも構いません。",
  ],
  [
    "จำนวน / หมายเหตุ (Quantity / Note)",
    "สินค้าใหม่: สต็อกเริ่มต้น (ว่าง = 0) และหมายเหตุ (ไม่บังคับ)\nสินค้าเดิม: จำนวนที่เปลี่ยนสต็อก",
    "新規商品：初期在庫（空欄＝0）とメモ（任意）。\n既存商品：在庫の変更数量。",
  ],
  [
    "ข้อกำหนด",
    "หนึ่งแถวต่อหนึ่งสินค้า ใช้จำนวนเต็ม ยกเว้นสินค้าชั่งขาย รองรับสูงสุด 3,000 แถว\nไฟล์นี้ไม่แก้ไขชื่อ ราคา หรือรายละเอียดอื่นของสินค้าเดิม: ถ้า SKU มีอยู่แล้ว ให้เว้นชื่อและราคาว่าง (หรือกรอกให้ตรงกับของเดิมทุกตัวอักษร) ไม่เช่นนั้นแถวนั้นจะผิดพลาด\nถ้ามีแถวผิดแม้แถวเดียว จะไม่บันทึกอะไรเลย",
    "1行につき1商品。計り売り以外は整数。最大3,000行。\nこのファイルは既存商品の名前・価格などは変更しません。既存のSKUでは商品名と価格を空欄にしてください（まったく同じ値ならOK）。異なるとその行はエラーになります。\n1行でも誤りがあると、何も保存されません。",
  ],
  [
    "แผ่นงาน (Sheet)",
    "แผ่น สินค้า = ใช้กรอกข้อมูลจริง (ว่างไว้ เพื่อไม่ให้นำเข้าตัวอย่างโดยไม่ตั้งใจ)\nแผ่น ตัวอย่าง = ตัวอย่างสินค้าใหม่ สินค้าชั่งขาย การรับเข้า และการนับสต็อก ให้คัดลอกแถวไปวางในแผ่น สินค้า เพื่อใช้งาน\nระบบอ่านเฉพาะแผ่นแรกเท่านั้น",
    "「สินค้า」シート＝実際に入力するシート（誤って例を取り込まないよう空欄です）。\n「ตัวอย่าง」シート＝新規商品・計り売り商品・入庫・棚卸の例です。使うときは行をコピーして「สินค้า」シートに貼り付けてください。\n読み込まれるのは最初のシートだけです。",
  ],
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
  const sheet = workbook.addWorksheet("สินค้า");
  sheet.addRow(HEADERS).font = { bold: true };
  sheet.columns = [{ width: 28 }, { width: 28 }, { width: 34 }, { width: 34 }, { width: 24 }, { width: 28 }, { width: 28 }, { width: 24 }, { width: 28 }, { width: 30 }, { width: 22 }, { width: 22 }, { width: 28 }, { width: 22 }, { width: 22 }, { width: 22 }, { width: 32 }];
  // Barcodes and SKUs are text, so Excel never turns them into numbers.
  sheet.getColumn(1).numFmt = "@";
  sheet.getColumn(2).numFmt = "@";
  sheet.getColumn(5).numFmt = "@";
  sheet.getColumn(14).numFmt = "@";
  // The examples are on their own sheet: the importer reads only the first sheet, so they can
  // never be imported by accident (copy a row over to use it).
  const example = workbook.addWorksheet("ตัวอย่าง");
  example.addRow(HEADERS).font = { bold: true };
  EXAMPLES.forEach((row) => example.addRow(row));
  example.columns = sheet.columns;
  example.getColumn(1).numFmt = "@";
  example.getColumn(2).numFmt = "@";
  example.getColumn(14).numFmt = "@";
  const help = workbook.addWorksheet("วิธีใช้");
  HELP.forEach((row, index) => {
    const added = help.addRow(row);
    if (index === 0) added.font = { bold: true };
    // Long explanations wrap inside their cell instead of running off the screen.
    added.alignment = { wrapText: true, vertical: "top" };
  });
  help.columns = [{ width: 36 }, { width: 80 }, { width: 80 }];

  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="product-import-template.xlsx"',
      "cache-control": "private, no-store",
    },
  });
}
