import ExcelJS from "exceljs";
import iconv from "iconv-lite";
import { describe, expect, it } from "vitest";
import { MAX_ROWS, csvToGrid, gridToRows, parseImportFile, zipLooksSafe } from "@/server/stock-import/parse";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("csv reading", () => {
  it("reads quotes, commas inside quotes, doubled quotes and line endings of every kind", () => {
    expect(csvToGrid('a,b\r\n"x, y","say ""hi"""\n1,2\r3,4')).toEqual([
      ["a", "b"], ["x, y", 'say "hi"'], ["1", "2"], ["3", "4"],
    ]);
  });

  it("picks the separator from the header line: comma, tab or semicolon", () => {
    expect(csvToGrid("a;b;c\n1;2;3")[1]).toEqual(["1", "2", "3"]);
    expect(csvToGrid("a\tb\tc\n1\t2\t3")[1]).toEqual(["1", "2", "3"]);
  });

  it("keeps a line break inside quotes as part of the cell", () => {
    expect(csvToGrid('a,b\n"line1\nline2",x')[1]).toEqual(["line1\nline2", "x"]);
  });
});

describe("header names", () => {
  const rowsOf = (header: string[], ...data: string[][]) => gridToRows([header, ...data]);

  it("understands English, Thai and Japanese headers, upper or lower case, full-width too", () => {
    for (const header of [
      ["SKU", "Type", "Quantity", "Note"],
      ["sku", "TYPE", "qty", "memo"],
      ["รหัสสินค้า", "ประเภท", "จำนวน", "หมายเหตุ"],
      ["商品コード", "種別", "数量", "備考"],
      ["ＳＫＵ", "Ｔｙｐｅ", "Ｑｕａｎｔｉｔｙ", "Ｎｏｔｅ"],
    ]) {
      expect(rowsOf(header, ["A-1", "in", "5", "n"]), header.join()).toEqual({
        ok: true,
        rows: [{ line: 2, sku: "A-1", barcode: "", type: "in", quantity: "5", note: "n" }],
      });
    }
  });

  it("reads the English name in brackets, as in the downloadable template", () => {
    const result = rowsOf(
      ["รหัสสินค้า / 商品コード (SKU)", "บาร์โค้ด / バーコード (Barcode)", "ประเภท / 種別 (Type)", "จำนวน / 数量 (Quantity)", "หมายเหตุ / メモ (Note)"],
      ["", "4901", "count", "3", "r"],
    );
    expect(result).toEqual({ ok: true, rows: [{ line: 2, sku: "", barcode: "4901", type: "count", quantity: "3", note: "r" }] });
  });

  it("works with a Barcode column and no SKU column, and with columns in any order", () => {
    expect(rowsOf(["Quantity", "Barcode", "Type"], ["2", "49", "in"])).toMatchObject({ ok: true, rows: [{ barcode: "49", quantity: "2" }] });
  });

  it("reads the product columns of the template, in English, Thai/Japanese with the English in brackets", () => {
    const result = rowsOf(
      [
        "SKU", "Barcode", "ชื่อสินค้า ไทย / 商品名 タイ語 (Name TH)", "ชื่อสินค้า ญี่ปุ่น / 商品名 日本語 (Name JA)", "หมวดหมู่ / カテゴリ (Category)",
        "ราคาขาย รวมภาษี / 販売価格 税込 (Price)", "อัตราภาษี % / 税率 % (Tax rate)", "ขายตามน้ำหนัก / 計り売り (Sold by weight)",
        "แจ้งเตือนสต็อกต่ำ / 在庫僅少通知 (Low stock alert)", "Type", "Quantity", "Note",
      ],
      ["PT-9", "4901", "ข้าว", "米", "Rice", "1,980", "8", "no", "5", "in", "24", "Opening"],
    );
    expect(result).toEqual({
      ok: true,
      rows: [{
        line: 2, sku: "PT-9", barcode: "4901", type: "in", quantity: "24", note: "Opening",
        nameTh: "ข้าว", nameJa: "米", category: "Rice", price: "1,980", taxRate: "8", soldByWeight: "no", lowStock: "5",
      }],
    });
  });

  it("a file without the product columns gives rows without them (stock-only files still work)", () => {
    const result = rowsOf(["SKU", "Type", "Quantity", "Note"], ["A", "in", "1", ""]);
    expect(result.ok && Object.keys(result.rows[0]).sort()).toEqual(["barcode", "line", "note", "quantity", "sku", "type"]);
  });

  it("needs Type, Quantity and SKU or Barcode", () => {
    expect(rowsOf(["SKU", "Quantity"], ["a", "1"])).toEqual({ ok: false, error: "import_missing_columns" });
    expect(rowsOf(["SKU", "Type"], ["a", "in"])).toEqual({ ok: false, error: "import_missing_columns" });
    expect(rowsOf(["Type", "Quantity"], ["in", "1"])).toEqual({ ok: false, error: "import_missing_columns" });
  });
});

describe("rows", () => {
  it("skips blank lines and keeps the spreadsheet row number", () => {
    const result = gridToRows([[], ["SKU", "Type", "Quantity"], ["a", "in", "1"], ["", "", ""], ["b", "in", "2"]]);
    expect(result.ok && result.rows.map((row) => [row.line, row.sku])).toEqual([[3, "a"], [5, "b"]]);
  });

  it("reports an empty file, and a file with only headers", () => {
    expect(gridToRows([])).toEqual({ ok: false, error: "import_empty" });
    expect(gridToRows([["SKU", "Type", "Quantity"]])).toEqual({ ok: false, error: "import_empty" });
  });

  it("refuses more than the row limit", () => {
    const grid = [["SKU", "Type", "Quantity"], ...Array.from({ length: MAX_ROWS + 1 }, (_, i) => [`p${i}`, "in", "1"])];
    expect(gridToRows(grid)).toEqual({ ok: false, error: "import_too_many_rows" });
    expect(gridToRows(grid.slice(0, -1)).ok).toBe(true);
  });
});

describe("files", () => {
  it("reads UTF-8 CSV with and without a byte-order mark", async () => {
    const csv = "SKU,Type,Quantity,Note\nA-1,count,5,棚卸 ขวด";
    for (const text of [csv, `\uFEFF${csv}`]) {
      const result = await parseImportFile("stock.csv", bytes(text));
      expect(result).toMatchObject({ ok: true, rows: [{ sku: "A-1", note: "棚卸 ขวด" }] });
    }
  });

  it("reads Shift-JIS CSV (what Excel in Japan saves)", async () => {
    const result = await parseImportFile("stock.csv", iconv.encode("商品コード,種別,数量,メモ\nA-1,棚卸,5,在庫調整", "shift_jis"));
    expect(result).toMatchObject({ ok: true, rows: [{ sku: "A-1", type: "棚卸", note: "在庫調整" }] });
  });

  it("reads an Excel file: text, numbers (barcodes), rich text, and formulas as their saved result", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("S");
    sheet.addRow(["SKU", "Barcode", "Type", "Quantity", "Note"]);
    sheet.addRow(["A-1", 4901234567894, "in", 5, { richText: [{ text: "rich " }, { text: "note" }] }]);
    sheet.addRow(["A-2", "", "count", { formula: "2+3", result: 5 }, "counted"]);
    const buffer = new Uint8Array(await workbook.xlsx.writeBuffer());
    const result = await parseImportFile("stock.xlsx", buffer);
    expect(result).toEqual({
      ok: true,
      rows: [
        { line: 2, sku: "A-1", barcode: "4901234567894", type: "in", quantity: "5", note: "rich note" },
        { line: 3, sku: "A-2", barcode: "", type: "count", quantity: "5", note: "counted" },
      ],
    });
  });

  it("refuses other file types, old .xls files and files that only pretend to be Excel", async () => {
    expect(await parseImportFile("stock.pdf", bytes("x"))).toEqual({ ok: false, error: "import_file_type" });
    expect(await parseImportFile("stock.xls", bytes("x"))).toEqual({ ok: false, error: "import_file_type" });
    expect(await parseImportFile("stock.xlsx", bytes("not a zip at all"))).toEqual({ ok: false, error: "import_file_unreadable" });
    const fakeZip = new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(await parseImportFile("stock.xlsx", fakeZip)).toEqual({ ok: false, error: "import_file_unreadable" });
  });

  it("never reads a formula as a command: a CSV cell like =1+1 stays text", async () => {
    const result = await parseImportFile("s.csv", bytes("SKU,Type,Quantity\n=1+1,in,1"));
    expect(result).toMatchObject({ ok: true, rows: [{ sku: "=1+1" }] });
  });
});

describe("zip safety", () => {
  it("accepts a real workbook and rejects one whose contents would unpack too large", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("S").addRow(["a"]);
    const buffer = new Uint8Array(await workbook.xlsx.writeBuffer());
    expect(zipLooksSafe(buffer)).toBe(true);
    expect(zipLooksSafe(buffer, 10)).toBe(false); // total unpacked size over the limit
    expect(zipLooksSafe(buffer, 50 * 1024 * 1024, 1)).toBe(false); // too many entries
    expect(zipLooksSafe(new Uint8Array(100))).toBe(false);
  });
});
